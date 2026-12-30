"""把出刊程序写好的 Markdown 变成整个网站。不联网，不调用 AI。"""
import argparse
import hashlib
import html
import json
import re
import shutil
from email.utils import format_datetime
from datetime import datetime, timedelta, timezone
from pathlib import Path

import markdown
from bs4 import BeautifulSoup, Comment

try:
    from . import machine
except ImportError:  # 直接运行 python daily/build.py 时
    import machine

ROOT = Path(__file__).resolve().parent
NAME = re.compile(r"^horizon-(\d{4}-\d{2}-\d{2})-zh\.md$")
ALLOWED = {"h2", "h3", "h4", "p", "ul", "ol", "li", "strong", "em", "a", "blockquote", "code", "hr", "br", "details", "summary"}
REFERRAL = re.compile(r"referral|[?&/](?:ref|invite|invitecode|register|join)(?:[=/]|$)", re.I)


def clean(md: str) -> BeautifulSoup:
    """日报来自 AI 和外部网页，只留白名单标签和安全链接，去掉推广链接。"""
    soup = BeautifulSoup(markdown.markdown(md), "html.parser")
    for c in soup.find_all(string=lambda s: isinstance(s, Comment)):
        c.extract()
    for t in soup.find_all(["script", "style", "iframe", "object", "svg", "form", "template"]):
        t.decompose()
    for t in soup.find_all(True):
        if t.name not in ALLOWED:
            t.unwrap()
            continue
        href, ident = t.get("href", ""), t.get("id", "")
        t.attrs = {}
        if re.fullmatch(r"[\w-]+", ident):
            t["id"] = ident
        if t.name == "a":
            if re.fullmatch(r"#[\w-]+", href):
                t["href"] = href
            elif re.match(r"https?://", href) and not REFERRAL.search(href):
                t.attrs |= {"href": href, "rel": "noopener", "target": "_blank"}
            elif href:
                t.unwrap()
    return soup


def beijing(text: str, year: int) -> str:
    """出刊程序 写的是 UTC 时间，换成北京时间。"""
    def fix(m):
        t = datetime(year, *map(int, m.groups())) + timedelta(hours=8)
        return f"{t.month}.{t.day} {t:%H:%M}"
    return re.sub(r"(\d{1,2})\s*月\s*(\d{1,2})\s*日\s+(\d{2}):(\d{2})", fix, text)


def stamp(text: str, year: int, month: int) -> str:
    """原文发布时间，写成带时区的标准格式。1 月的刊期里出现 12 月，说明是上一年。"""
    m = re.search(r"(\d{1,2})\s*月\s*(\d{1,2})\s*日\s+(\d{2}):(\d{2})", text)
    if not m:
        return ""
    mo, *rest = map(int, m.groups())
    return (datetime(year - (mo > month), mo, *rest) + timedelta(hours=8)).isoformat() + "+08:00"


def load(path: Path) -> dict:
    """拆成一条条新闻，按 出刊程序 的打分从高到低排。出刊程序 改了格式也能显示，只是少一点排版。"""
    date = NAME.match(path.name).group(1)
    _, sep, body = path.read_text("utf-8").partition("\n## ")
    soup, stories, section = clean("## " + body if sep else ""), [], ""
    for node in [n for n in soup.contents if getattr(n, "name", None)]:
        if node.name == "h2":
            section = node.get_text(" ", strip=True)
        elif node.name == "h3":
            link, text = node.find("a", href=True), node.get_text(" ", strip=True)
            score = re.search(r"([\d.]+)/10\s*$", text)
            stories.append({"title": re.sub(r"\s*⭐️?\s*[\d.?]+/10\s*$", "", text), "url": link["href"] if link else "", "score": float(score.group(1)) if score else 0,
                            "section": section, "tags": "", "src": "", "source": "", "at": "", "text": "", "notes": []})
        elif stories and node.name != "hr" and node.get_text(strip=True):
            fill(stories[-1], node, int(date[:4]), int(date[5:7]))
    for s in stories:
        s["group"] = s["section"]
        if s["section"] == "加密":
            s["section"] = topic(s["title"], s["tags"])
    stories.sort(key=lambda s: (-s["score"], ORDER.index(s["section"]) if s["section"] in ORDER else len(ORDER)))  # 同分时加密在前
    kept = []
    for s in stories:
        # 出刊程序只在栏目内去重。同一件事进了两个栏目时，只留排在前面的那条
        if not any(k["group"] != s["group"] and same_event(k["title"], s["title"]) for k in kept):
            # 网址用来源链接算出，同一天重新出刊、换了顺序也不变
            kept.append(s | {"path": f'/news/{date}/{hashlib.sha256((s["url"] or s["title"]).encode()).hexdigest()[:8]}/'})
    return {"date": date, "stories": kept}


TOPICS = (("安全", "攻击|黑客|被盗|盗币|盗窃|漏洞|入侵|私钥|泄露|钓鱼|安全"), ("监管", "监管|法案|立法|新规|禁止|SEC|CFTC|执法|起诉|诉讼|制裁|牌照|税|政策|合规|央行"),
          ("市场", "ETF|价格|行情|(?:比特币|以太坊|BTC|ETH).{0,6}(?:重回|跌破|突破|升破|涨|跌)|资金流|清算|期货|利率|加息|降息|增持|减持|储备|上线交易|下架|市场"))


def topic(title: str, tags: str) -> str:
    """只做加密以后，用细分主题代替统一的“加密”。先看标题，再看 AI 写的标签。"""
    return next((name for text in (title, tags) for name, words in TOPICS if re.search(words, text)), "行业")


def same_event(a: str, b: str) -> bool:
    """两个标题的词块有一半以上相同，就当作同一件事。英文和数字按整词，中文按相邻两字。"""
    def parts(text):
        words = set(re.findall(r"[a-z]+|\d[\d.,]*", text.lower()))
        return words | {run[i:i + 2] for run in re.findall(r"[\u4e00-\u9fff]+", text) for i in range(len(run) - 1)}
    x, y = parts(a), parts(b)
    return bool(x and y) and len(x & y) / min(len(x), len(y)) >= 0.5


def fill(story: dict, node, year: int, month: int) -> None:
    """把一段内容归到来源、背景说明或正文。标签不能点，网页上不显示。"""
    text = node.get_text(" ", strip=True)
    if node.name == "p" and text.startswith("标签"):
        story["tags"] = text
        return
    if node.name == "p" and re.match(r"^(rss|telegram|twitter|reddit|hackernews|github)\s·", text):
        name, dot, rest = re.sub(r"^\w+\s·\s*", "", text).partition(" · ")
        story["source"] = CHANNELS.get(name.lstrip("@"), name)
        story["src"] = beijing(story["source"] + dot + rest, year)
        story["at"] = stamp(rest, year, month)
        return
    label = node.find("strong") if node.name == "p" else None
    if label and (m := re.fullmatch(r"「(.+)」", label.get_text(strip=True))):
        label.decompose()
        story["notes"].append((heading(m.group(1)), node.decode_contents().strip()))
    elif node.name != "details":  # 检索用的参考链接只留在数据分支，卡片保留原文链接
        story["text"] += str(node)


def heading(text: str) -> str:
    """AI 起的小标题常有出入，统一成三种。"""
    for word, name in (("背景", "背景"), ("影响", "影响"), ("后续", "接下来"), ("接下来", "接下来"), ("关注", "接下来")):
        if word in text:
            return name
    return text


ORDER = ["安全", "监管", "市场", "行业", "宏观与市场", "AI 与科技"]  # 最后两个只在改为只做加密之前的旧刊里出现
CHANNELS = {"wublockchainenglish": "吴说", "BWEnews": "方程式新闻", "binance_announcements": "币安公告", "okxannouncements": "OKX 公告", "upbit_news": "Upbit 公告",
            "hyperliquid_announcements": "Hyperliquid 公告", "investigations": "ZachXBT"}
SITE, NAME_ZH = machine.SITE, machine.NAME
KEEP = 3  # 网页只放最近几天


X = '<svg class="xi" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M14.234 10.162 22.977 0h-2.072l-7.591 8.824L7.251 0H.258l9.168 13.343L.258 24H2.33l8.016-9.318L16.749 24h6.993zm-2.837 3.299-.929-1.329L3.076 1.56h3.182l5.965 8.532.929 1.329 7.754 11.09h-3.182z"/></svg>'  # 图标来自 simple-icons（CC0）
SHARE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3.5M7.5 8 12 3.5 16.5 8M5 12.5V19a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-6.5"/></svg>'
FOOT = '由 AI 根据公开来源整理，可能有错，请以原文为准。不构成投资建议。时间为北京时间。<a href="https://www.xiyu.im/xiyu999.html">xiyu999</a> <a href="/feed.xml">RSS</a> <a href="/developers/">AI 与开发者</a> <a href="/legal/">版权与来源</a> <a href="/contact/">联系</a>'
e = html.escape


def meta(s: dict, date: str, today: str) -> str:
    name, _, time = s["src"].partition(" · ")
    link = f'<a href="{e(s["url"])}" rel="noopener" target="_blank">{e(name or "原文")}</a>' if s["url"] else f"<span>{e(name)}</span>"
    return (f'<div class="meta"><span class="badge" data-variant="secondary">{e(s["section"])}</span>{link}<time>{e(time.replace(" · ", "，").removeprefix(today))}</time>'
            f'<a class="share" href="{s["path"]}" aria-label="分享：{e(s["title"])}" title="分享">{SHARE}</a></div>')


def notes(s: dict) -> str:
    text = "".join(f"<p><b>{e(k)}</b>{v}</p>" for k, v in s["notes"])
    return f"<footer>{text}</footer>" if text else ""


def when(d: dict) -> tuple:
    t = datetime.fromisoformat(d["date"])
    return t.month, t.day, "周" + "一二三四五六日"[t.weekday()]


def shell(title: str, desc: str, path: str, main: str, kind: str = "", data: str = "", styles: tuple = (), foot: str = f"<footer>{FOOT}</footer>\n") -> str:
    """所有页面共用的外壳。"""
    css = "".join((ROOT / f).read_text("utf-8") for f in ("ui/ui.css", "page.css", *styles))
    css = re.sub(r"/\*(?!!).*?\*/|\n", "", css, flags=re.S)  # 注释不发给读者，许可声明（/*!）留着
    theme, script, logo = (re.sub(r"^// .*\n", "", (ROOT / f).read_text("utf-8"), flags=re.M).strip() for f in ("theme.js", "page.js", "logo.svg"))
    return f"""<!doctype html>
<html lang="zh-CN" data-reader="daily-cards"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title><meta name="description" content="{e(desc)}"><link rel="canonical" href="{SITE}{path}">
<meta name="theme-color" content="#f7931a">
<meta property="og:site_name" content="{NAME_ZH}"><meta property="og:title" content="{title}"><meta property="og:description" content="{e(desc)}"><meta property="og:url" content="{SITE}{path}"><meta property="og:image" content="{SITE}/assets/images/social-v6.png"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:site" content="@ohxiyu">
<link rel="alternate" type="application/rss+xml" title="{NAME_ZH}" href="/feed.xml"><link rel="alternate" type="text/markdown" href="{path}index.md"><link rel="describedby" type="text/plain" href="/llms.txt"><link rel="icon" type="image/svg+xml" href="/assets/daily/icon.svg"><link rel="apple-touch-icon" href="/assets/images/apple-touch-icon.png">
<style>{css}</style><script>{theme}</script>{data}</head>
<body id="top"{kind}><header class="top"><a class="name" href="{"#top" if path == "/" else "/"}" aria-label="{NAME_ZH}">{logo}</a><nav><a href="https://www.xiyu.im/xiyu999.html">xiyu999</a><a href="/feed.xml">RSS</a><a href="https://x.com/ohxiyu" rel="noopener" target="_blank" aria-label="在 X 上关注 @ohxiyu" title="在 X 上关注 @ohxiyu">关注<i>ohxiyu</i></a></nav></header>
<main>{main}</main>
{foot}<script>{script}</script></body></html>"""


def story_page(d: dict, s: dict) -> str:
    """单条新闻的长期网址，内容和首页卡片相同。"""
    _, m, day = map(int, d["date"].split("-"))
    others = "".join(f'<li><a href="{o["path"]}">{e(o["title"])}</a></li>' for o in d["stories"] if o is not s)
    more = f'<nav class="more"><h2><a href="/news/{d["date"]}/">{m} 月 {day} 日的其他新闻</a></h2><ul>{others}</ul></nav>' if others else ""
    read = f'<a class="read" href="{e(s["url"])}" rel="noopener" target="_blank">阅读原文</a>' if s["url"] else ""
    main = f'<article class="story" data-date="{d["date"]}">{meta(s, d["date"], "")}<h1>{e(s["title"])}</h1><section>{s["text"]}</section>{notes(s)}<div class="next">{read}<a href="https://x.com/ohxiyu" rel="noopener" target="_blank">{X}关注 @ohxiyu</a></div></article>{more}'
    desc = " ".join(BeautifulSoup(s["text"], "html.parser").get_text(" ").split())[:120]
    return shell(f'{e(s["title"])} | {NAME_ZH}', desc, s["path"], main, ' class="one"', machine.story_ld(d, s))


def text_page(name: str, text: str) -> str:
    """版权、联系和开发者说明，内容在 pages/ 里。"""
    title = text.partition("\n")[0].lstrip("# ")
    body = markdown.markdown(text, extensions=["tables", "fenced_code"])
    return shell(f"{title} | {NAME_ZH}", title, f"/{name}/", f'<article class="story page">{body}</article>', ' class="one"', styles=("text.css",))


def build(src: Path, out: Path) -> int:
    """写入整个网站，返回首页显示的天数。"""
    every = sorted((load(p) for p in [*src.glob("*.md"), *(ROOT / "archive").glob("*.md")] if NAME.match(p.name)), key=lambda d: d["date"], reverse=True)
    every = [d for d in every if d["stories"]]
    days = every[:KEEP]
    texts = {p.stem: p.read_text("utf-8") for p in sorted((ROOT / "pages").glob("*.md"))}

    def card(s, i, date, today, wide):
        kind = "pick" if wide is None else f'card{wide}" data-size="sm'
        return (f'<article class="{kind}" data-date="{date}" id="{date}-{i}"><header>{meta(s, date, today)}'
                f'<h3>{e(s["title"])}</h3></header><section>{s["text"]}</section>{notes(s)}</article>')

    def day(d, home=False):
        """一期：日期标题、去另外两天的链接和全部新闻。首页一条一行，日期页用卡片。"""
        m, dd, week = when(d)
        n = len(d["stories"])
        # 让头条加宽，正好把每行填满：三栏时头条占 2 或 3 格，不够再让第 2 条占 2 格；两栏时同理
        lead = {2: " w2", 1: " w3", 0: " w3"}[n % 3] + " t2"
        body = "".join(card(s, i, d["date"], f"{m}.{dd} ", None if home else lead if i == 1 else (" w2" if i == 2 and n % 3 == 0 else "") + (" t2" if i == n and n % 2 == 0 else ""))
                       for i, s in enumerate(d["stories"], 1))
        others = "".join(f'<a href="{"" if home else "/"}#{o["date"]}">{when(o)[0]}.{when(o)[1]}<span> {when(o)[2]}</span></a>' for o in [o for o in days if o is not d][:KEEP - 1])
        return f'<section class="day" id="{d["date"]}"><header><h2>{m} 月 {dd} 日</h2><p>{week}，{n} 条</p><nav aria-label="其他日期">{others}</nav></header><div{"" if home else ' class="grid"'}>{body}</div></section>'

    desc = "；".join(s["title"] for s in days[0]["stories"][:3])
    # 首页和 xiyuNews Desk 是同一个版面：宽屏左边滚动新闻、右边精选，手机上分两个标签。滚动新闻由 desk.js 载入，载入不了就只有精选
    def home(tab, live=""):
        tabs = "".join(f'<button type="button" data-tab="{name}">{label}</button>' for name, label in (("picks", "今日精选"), ("live", "滚动新闻")))
        return f'<h1 class="hide">{NAME_ZH}：每日加密货币新闻精选和滚动新闻</h1><div class="work" data-tab="{tab}"><div class="tabs">{tabs}</div>{live}<div class="picks">{"".join(day(d, True) for d in days)}<footer>{FOOT}</footer></div></div>'
    # 首页打开后才用到滚动新闻的样式，跟着脚本一起走。网址带内容编号，浏览器可以一直存着
    script = "const STYLE = " + json.dumps(re.sub(r"/\*.*?\*/|\n", "", (ROOT / "desk.css").read_text("utf-8"), flags=re.S), ensure_ascii=False) + ";\n" + (ROOT / "desk.js").read_text("utf-8")
    split = (ROOT / "split.js").read_text("utf-8").replace("DESK_JS", "/assets/daily/desk.js?v=" + hashlib.sha256(script.encode()).hexdigest()[:8])
    split = "<script>" + re.sub(r"^// .*\n|  // .*", "", split, flags=re.M).strip() + "</script>"
    page = shell(NAME_ZH, desc, "/", home("picks"), ' class="home"', split + machine.list_ld(days[0], "/"), ("home.css",), "")

    def day_page(n, d):
        """某一天的全部新闻。首页只放三天，更早的从这里看。"""
        m, dd, _ = when(d)
        near = [(every[n + 1], "前一期") if n + 1 < len(every) else None, (every[n - 1], "后一期") if n else None]
        links = "".join(f'<a href="/news/{x["date"]}/">{name}：{when(x)[0]} 月 {when(x)[1]} 日</a>' for x, name in filter(None, near))
        return shell(f"{d['date'][:4]} 年 {m} 月 {dd} 日加密货币新闻 | {NAME_ZH}", "；".join(s["title"] for s in d["stories"][:3]), f"/news/{d['date']}/",
                     f'<h1 class="hide">{m} 月 {dd} 日加密货币新闻</h1>' + day(d) + f'<div class="next">{links}</div>', "", machine.list_ld(d, f"/news/{d['date']}/"), ("cards.css",))
    items = "".join(f'<item><title>{e(s["title"])}</title><link>{SITE}{s["path"]}</link><guid>{SITE}{s["path"]}</guid><category>{e(s["section"])}</category><pubDate>{format_datetime(datetime.fromisoformat(d["date"]).replace(tzinfo=timezone.utc))}</pubDate><description>{e(s["text"])}</description></item>' for d in days for s in d["stories"])
    feed = f'<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>{NAME_ZH}</title><link>{SITE}/</link><description>每天早上更新的加密货币新闻</description><language>zh-CN</language>{items}</channel></rss>'
    (out / "assets/daily").mkdir(parents=True, exist_ok=True)
    (out / "index.html").write_text(page, "utf-8")
    shutil.copytree(ROOT / "static", out, dirs_exist_ok=True)
    rendered = {f"/{name}/": text_page(name, text) for name, text in texts.items()}
    for n, d in enumerate(every):
        rendered |= {f"/news/{d['date']}/": day_page(n, d)} | {s["path"]: story_page(d, s) for s in d["stories"]}
    for path, markup in rendered.items():
        (out / path.strip("/")).mkdir(parents=True, exist_ok=True)
        (out / path.strip("/") / "index.html").write_text(markup, "utf-8")
    machine.write(every, days, texts, out)
    (out / "feed.xml").write_text(feed, "utf-8")
    pages = [("/", days[0]["date"])] + [(f"/{name}/", "") for name in texts] + [(f"/news/{d['date']}/", d["date"]) for d in every] + [(s["path"], d["date"]) for d in every for s in d["stories"]]
    (out / "sitemap.xml").write_text('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
                                     + "".join(f"<url><loc>{SITE}{p}</loc>" + (f"<lastmod>{d}</lastmod>" if d else "") + "</url>" for p, d in pages) + "</urlset>", "utf-8")
    lost = '<article class="story"><h1>这个页面不存在</h1><section><p>链接可能写错了，也可能已经下线。</p></section><div class="next"><a class="read" href="/">看最新新闻</a></div></article>'
    (out / "404.html").write_text(shell(f"页面不存在 | {NAME_ZH}", "这个页面不存在", "/404.html", lost, ' class="one"').replace("<title>", '<meta name="robots" content="noindex"><title>', 1), "utf-8")
    # xiyuNews Desk，滚动新闻面板。这里只有外壳，内容由 worker/src/desk.ts 填入
    desk = shell(f"xiyuNews Desk | {NAME_ZH}", "", "/desk/", home("live", "<!--desk-->"), ' class="home"', split, ("home.css", "desk.css"), "").replace("<title>", '<meta name="robots" content="noindex"><title>', 1)
    (out / "desk.html").write_text(desk, "utf-8")
    (out / "legal").mkdir(exist_ok=True)
    for file, name in (("LICENSE", "software-license"), ("CONTENT-LICENSE.md", "content-rights"), ("THIRD_PARTY_NOTICES.md", "third-party-notices")):
        shutil.copy(ROOT.parent / file, out / f"legal/{name}.txt")
    shutil.copy(ROOT / "icon.svg", out / "assets/daily/icon.svg")
    (out / "assets/daily/desk.js").write_text(script, "utf-8")
    for file in ("ui/geist.woff2", "ui/qr.js", "share.js"):
        shutil.copy(ROOT / file, out / "assets/daily" / Path(file).name)
    return len(days)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("summaries", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--expect", help="必须出成这一天，而且至少 3 条；用来在保存前拦下空日报")
    args = parser.parse_args()
    if args.expect:
        found = [load(p) for p in args.summaries.glob("*.md") if NAME.match(p.name) and args.expect in p.name]
        count = len(found[0]["stories"]) if found else 0
        if count < 3:
            raise SystemExit(f"::error::{args.expect} 的日报只有 {count} 条，不保存，等下次重试")
    if not any(NAME.match(p.name) for p in args.summaries.glob("*.md")):
        raise SystemExit("::error::没有找到任何日报，不生成网站")
    print(f"首页显示最近 {build(args.summaries, args.out)} 天")

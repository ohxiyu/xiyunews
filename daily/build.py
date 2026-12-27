"""把出刊程序写好的 Markdown 变成首页和 RSS。不联网，不调用 AI。"""
import argparse
import html
import re
import shutil
from email.utils import format_datetime
from datetime import datetime, timedelta, timezone
from pathlib import Path

import markdown
from bs4 import BeautifulSoup, Comment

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
                            "section": section, "src": "", "text": "", "notes": []})
        elif stories and node.name != "hr" and node.get_text(strip=True):
            fill(stories[-1], node, int(date[:4]))
    stories.sort(key=lambda s: (-s["score"], ORDER.index(s["section"]) if s["section"] in ORDER else len(ORDER)))  # 同分时加密在前
    kept = []
    for s in stories:
        # 出刊程序只在栏目内去重。同一件事进了两个栏目时，只留排在前面的那条
        if not any(k["section"] != s["section"] and same_event(k["title"], s["title"]) for k in kept):
            kept.append(s)
    return {"date": date, "stories": kept}


def same_event(a: str, b: str) -> bool:
    """两个标题的词块有一半以上相同，就当作同一件事。英文和数字按整词，中文按相邻两字。"""
    def parts(text):
        words = set(re.findall(r"[a-z]+|\d[\d.,]*", text.lower()))
        return words | {run[i:i + 2] for run in re.findall(r"[\u4e00-\u9fff]+", text) for i in range(len(run) - 1)}
    x, y = parts(a), parts(b)
    return bool(x and y) and len(x & y) / min(len(x), len(y)) >= 0.5


def fill(story: dict, node, year: int) -> None:
    """把一段内容归到来源、背景说明或正文。标签不能点，网页上不显示。"""
    text = node.get_text(" ", strip=True)
    if node.name == "p" and text.startswith("标签"):
        return
    if node.name == "p" and re.match(r"^(rss|telegram|twitter|reddit|hackernews|github)\s·", text):
        story["src"] = beijing(re.sub(r"^\w+\s·\s*", "", text), year)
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


ORDER = ["加密", "宏观与市场", "AI 与科技"]
SITE = "https://xiyu.news"
NAME_ZH = "xiyu 日报"
KEEP = 3  # 网页只放最近几天


def build(src: Path, out: Path) -> int:
    """写入首页、字体、图标和 RSS，返回显示的天数。没有内容时什么都不写，线上沿用原首页。"""
    days = sorted((load(p) for p in src.glob("*.md") if NAME.match(p.name)), key=lambda d: d["date"], reverse=True)
    days = [d for d in days if d["stories"]][:KEEP]
    if not days:
        return 0
    e, logo = html.escape, (ROOT / "logo.svg").read_text("utf-8").strip()

    def when(d):
        t = datetime.fromisoformat(d["date"])
        return t.month, t.day, "周" + "一二三四五六日"[t.weekday()]

    def card(s, i, today, wide):
        name, _, time = s["src"].partition(" · ")
        link = f'<a href="{e(s["url"])}" rel="noopener" target="_blank">{e(name or "原文")}</a>' if s["url"] else e(name)
        notes = "".join(f"<p><b>{e(k)}</b>{v}</p>" for k, v in s["notes"])
        return (f'<article class="card{wide}" data-size="sm" id="{i}"><header><div class="meta"><span class="badge" data-variant="secondary">{e(s["section"])}</span>{link}<time>{e(time.replace(" · ", "，").removeprefix(today))}</time></div>'
                f'<h3>{e(s["title"])}</h3></header><section>{s["text"]}</section>' + (f"<footer>{notes}</footer>" if notes else "") + "</article>")

    def day(d):
        m, dd, week = when(d)
        n = len(d["stories"])
        # 让头条加宽，正好把每行填满：三栏时头条占 2 或 3 格，不够再让第 2 条占 2 格；两栏时同理
        lead = {2: " w2", 1: " w3", 0: " w3"}[n % 3] + " t2"
        body = "".join(card(s, f'{d["date"]}-{i}', f"{m}.{dd} ", lead if i == 1 else (" w2" if i == 2 and n % 3 == 0 else "") + (" t2" if i == n and n % 2 == 0 else ""))
                       for i, s in enumerate(d["stories"], 1))
        return f'<section class="day" id="{d["date"]}"><h2>{m} 月 {dd} 日<span>{week}，{n} 条</span></h2><div class="grid">{body}</div></section>'

    tabs = "".join(f'<a href="#{d["date"]}">{when(d)[0]}.{when(d)[1]}<span>{when(d)[2]}</span></a>' for d in days)
    desc = "；".join(s["title"] for s in days[0]["stories"][:3])
    css = "".join((ROOT / f).read_text("utf-8") for f in ("ui/ui.css", "page.css"))
    theme, script = ((ROOT / f).read_text("utf-8") for f in ("theme.js", "page.js"))
    page = f"""<!doctype html>
<html lang="zh-CN" data-reader="daily-cards"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{NAME_ZH}</title><meta name="description" content="{e(desc)}"><link rel="canonical" href="{SITE}/">
<meta property="og:title" content="{NAME_ZH}"><meta property="og:description" content="{e(desc)}"><meta property="og:url" content="{SITE}/"><meta name="twitter:card" content="summary">
<link rel="alternate" type="application/rss+xml" title="{NAME_ZH}" href="/feed.xml"><link rel="icon" type="image/svg+xml" href="/assets/daily/icon.svg">
<style>{css}</style><script>{theme}</script></head>
<body id="top"><header class="top"><a class="name" href="#top" aria-label="{NAME_ZH}">{logo}</a><nav class="tabs" aria-label="选择日期">{tabs}</nav><a class="x" href="https://x.com/ohxiyu" rel="noopener">关注 X</a></header>
<main>{"".join(map(day, days))}</main>
<footer>由 AI 根据公开来源整理，可能有错，请以原文为准。不构成投资建议。时间为北京时间。<a href="/feed.xml">RSS</a> <a href="/legal/">版权与来源</a></footer>
<script>{script}</script></body></html>"""
    items = "".join(f'<item><title>{e(d["date"] + " " + d["stories"][0]["title"])}</title><link>{SITE}/#{d["date"]}</link><guid>{SITE}/#{d["date"]}</guid><pubDate>{format_datetime(datetime.fromisoformat(d["date"]).replace(tzinfo=timezone.utc))}</pubDate><description>{e("；".join(s["title"] for s in d["stories"]))}</description></item>' for d in days)
    feed = f'<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>{NAME_ZH}</title><link>{SITE}/</link><description>{NAME_ZH}</description><language>zh-CN</language>{items}</channel></rss>'
    for folder in ("daily-home", "assets/daily"):
        (out / folder).mkdir(parents=True, exist_ok=True)
    (out / "daily-home/index.html").write_text(page, "utf-8")
    (out / "feed.xml").write_text(feed, "utf-8")
    shutil.copy(ROOT / "icon.svg", out / "assets/daily/icon.svg")
    shutil.copy(ROOT / "ui/geist.woff2", out / "assets/daily/geist.woff2")
    return len(days)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("summaries", type=Path)
    parser.add_argument("out", type=Path)
    args = parser.parse_args()
    n = build(args.summaries, args.out)
    print(f"卡片日报：显示最近 {n} 天" if n else "没有可显示的日报，沿用原首页")

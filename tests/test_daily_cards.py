"""卡片日报首页：排序、清洗、体积和发布身份。不联网，不调用 AI。"""
import importlib.util
import json
from pathlib import Path
import re

from bs4 import BeautifulSoup
import pytest

from scripts.edge_build_cache import build_key
from scripts.verify_daily_deployment import same_page

ROOT = Path(__file__).parents[1]
spec = importlib.util.spec_from_file_location("daily_cards_build", ROOT / "daily/build.py")
cards = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cards)

MD = """# 每日速递 - 2026-12-27

> 从 199 条内容中筛选出 1 条重要资讯。

---

**加密**
1. [标题甲](#item-crypto-news-1) ⭐️ 8.8/10

---

## 加密

<a id="item-crypto-news-1"></a>
### [标题甲](https://a.com/x) ⭐️ 8.8/10

正文<script>alert(1)</script> [坏](javascript:alert(1)) [返佣](https://web3.binance.com/referral?ref=ABC) <img src=x onerror=alert(1)>

rss · The Block · 12月26日 18:12

**「背景」** 说明甲

**标签**: `#比特币`, `#安全`
"""


def page(tmp_path):
    src, out = tmp_path / "s", tmp_path / "o"
    src.mkdir()
    low = MD.split("## 加密\n", 1)[1].replace("8.8/10", "7.1/10").replace("标题甲", "另一条新闻")
    for day in ("24", "25", "26", "27"):
        md = MD.replace("## 加密\n", "## 宏观与市场\n" + low + "\n## 加密\n") if day == "27" else MD
        (src / f"horizon-2026-12-{day}-zh.md").write_text(md, "utf-8")
    assert cards.build(src, out) == 3
    return out, (out / "daily-home/index.html").read_text("utf-8")


def test_three_days_sorted_by_score_with_sources_and_beijing_time(tmp_path):
    out, html = page(tmp_path)
    assert 'id="2026-12-25"' in html and "2026-12-24" not in html
    assert html.index("<h3>标题甲") < html.index("<h3>另一条新闻")
    assert "/10" not in html and "标签" not in html
    assert html.count("</a><time>02:12</time>") == 2 and html.count("</a><time>12.27 02:12</time>") == 2
    assert "<p><b>背景</b>说明甲</p>" in html and 'data-variant="secondary">安全</span>' in html
    assert '<link rel="canonical" href="https://xiyu.news/">' in html and 'data-reader="daily-cards"' in html
    ids = re.findall(r'\bid="([^"]+)"', html)
    assert len(ids) == len(set(ids))
    assert set(re.findall(r'href="#([^"]+)"', html)) <= set(ids)
    feed = (out / "feed.xml").read_text("utf-8")
    assert feed.count("<item>") == 4 and "/#" not in feed
    assert "日报" not in re.sub(r"<style>.*?</style>", "", html, flags=re.S)


def test_every_story_keeps_its_own_address_after_leaving_the_homepage(tmp_path):
    out, html = page(tmp_path)
    links = re.findall(r'class="share" href="(/news/[^"]+)"', html)
    assert len(links) == html.count("<article") and all(re.fullmatch(r"/news/\d{4}-\d{2}-\d{2}/[0-9a-f]{8}/", x) for x in links)
    pages = {"/" + p.parent.relative_to(out).as_posix() + "/": p.read_text("utf-8") for p in out.glob("news/*/*/index.html")}
    assert set(links) < set(pages) and any("/2026-12-24/" in x for x in pages)
    for path, story in pages.items():
        assert f'<link rel="canonical" href="https://xiyu.news{path}">' in story and story.count("<h1>") == 1
        assert "<h1>标题甲" in story or "<h1>另一条新闻" in story
        assert set(re.findall(r'href="(/news/[^"]+)"', story)) <= set(pages)
        for bad in ("onerror", "javascript:", "referral", "<img"):
            assert bad not in story.split("<main>")[1].split("</main>")[0]


def test_share_panel_loads_only_shipped_files(tmp_path):
    out, html = page(tmp_path)
    assert 'import("/assets/daily/share.js")' in html
    share = (out / "assets/daily/share.js").read_text("utf-8")
    assert re.findall(r'from "\./([\w.]+)"', share) == ["qr.js"] and (out / "assets/daily/qr.js").is_file()
    assert "https://" not in re.sub(r"https://(xiyu\.news|x\.com/intent/post)", "", share)


def test_untrusted_markup_and_referral_links_are_removed(tmp_path):
    _, html = page(tmp_path)
    body = html.split("<main>")[1].split("</main>")[0]
    for bad in ("<script", "onerror", "javascript:", "referral", "<img"):
        assert bad not in body


def test_page_is_self_contained_and_within_the_reader_budget(tmp_path):
    out, html = page(tmp_path)
    inline = BeautifulSoup(html, "html.parser").find_all(["style", "script"])
    assert len(inline) == 3 and not any(x.attrs for x in inline)
    assert sum(len(x.string.encode()) for x in inline) <= 20_000
    assert 'rel="stylesheet"' not in html
    for path in re.findall(r"/assets/daily/[\w.]+", html):
        assert (out / path.lstrip("/")).is_file()


def test_empty_edition_is_rejected_before_it_is_saved(tmp_path):
    import subprocess
    import sys
    day = tmp_path / "horizon-2026-12-27-zh.md"
    check = lambda: subprocess.run([sys.executable, ROOT / "daily/build.py", tmp_path, tmp_path / "o", "--expect", "2026-12-27"], capture_output=True, text=True)
    assert check().returncode and "只有 0 条" in check().stderr
    day.write_text(MD, "utf-8")
    assert "只有 1 条" in check().stderr
    day.write_text(MD + MD.split("## 加密\n", 1)[1].replace("标题甲", "比特币上涨") + MD.split("## 加密\n", 1)[1].replace("标题甲", "以太坊升级"), "utf-8")
    assert check().returncode == 0


def test_sitemap_and_lost_page_use_live_addresses(tmp_path):
    out, _ = page(tmp_path)
    found = re.findall(r"<loc>https://xiyu.news(/[^<]*)</loc>", (out / "sitemap.xml").read_text("utf-8"))
    assert all((out / p.strip("/") / "index.html").is_file() for p in found if p.startswith("/news/")) and len(found) > 5
    assert 'content="noindex"' in (out / "404.html").read_text("utf-8")


def test_no_edition_writes_nothing_so_the_signed_homepage_stays(tmp_path):
    assert cards.build(tmp_path, tmp_path / "o") == 0
    assert not (tmp_path / "o").exists()


def test_model_matches_the_existing_provider_without_a_stored_key():
    ai = json.loads((ROOT / "daily/config.json").read_text())["ai"]
    production = json.loads((ROOT / "data/config.github.json").read_text())["ai"]
    for key in ("model", "base_url", "api_key_env"):
        assert ai[key] == production[key]
    assert ai["extra_body"] == {"enable_thinking": False} and "api_key" not in ai


def test_a_new_edition_always_changes_the_deployment_identity():
    keys = {build_key("a" * 40, b"tree", daily) for daily in ("", "b" * 40, "c" * 40)}
    assert len(keys) == 3
    with pytest.raises(ValueError):
        build_key("a" * 40, b"tree", "daily-data")


def test_producer_never_touches_main_or_gh_pages_and_deploys_through_one_workflow():
    text = (ROOT / ".github/workflows/daily-cards.yml").read_text()
    assert "git push -q origin HEAD:daily-data" in text and text.count("git push") == 1
    assert "gh-pages" not in text and "wrangler" not in text
    assert "gh workflow run cloudflare-unified.yml" in text
    deploy = (ROOT / ".github/workflows/cloudflare-unified.yml").read_text()
    assert deploy.index("daily/build.py") < deploy.index("npx wrangler deploy")


def test_verification_tolerates_only_an_injected_tail(tmp_path):
    _, html = page(tmp_path)
    tail = "</body></html>"
    beacon = html.removesuffix(tail) + '<script defer src="https://static.cloudflareinsights.com/beacon.min.js"></script>' + tail
    assert same_page(html, html) and same_page(beacon, html)
    assert not same_page(html.replace("标题甲", "标题乙"), html)
    assert not same_page(html[: len(html) // 2], html) and not same_page("", html)


def test_equal_scores_put_crypto_first_and_headings_are_uniform(tmp_path):
    item = "### [{}](https://a.com/x) ⭐️ 8.0/10\n\n正文\n\nrss · A · 12月27日 01:00\n\n**「{}」** 说明\n\n<details><summary>参考链接</summary><ul><li>x</li></ul></details>\n\n"
    md = "# 日报\n\n---\n\n## AI 与科技\n\n" + item.format("科技", "具体影响") + "## 加密\n\n" + item.format("加密一", "后续关注") + item.format("加密二", "背景信息")
    path = tmp_path / "horizon-2026-12-27-zh.md"
    path.write_text(md, "utf-8")
    stories = cards.load(path)["stories"]
    assert [s["title"] for s in stories] == ["加密一", "加密二", "科技"]
    assert [s["notes"][0][0] for s in stories] == ["接下来", "背景", "影响"]
    assert all("参考链接" not in s["text"] for s in stories)


def test_writers_cannot_cite_earlier_issues():
    assert [p.parent.name for p in (ROOT / "daily/profiles").glob("*/profile.json")] == ["crypto-news"]
    for profile in ("crypto",):
        folder = ROOT / f"daily/profiles/{profile}-news"
        assert "history_search" not in (folder / "profile.json").read_text() + (folder / "enrichment.md").read_text()
        assert "Never mention this publication" in (folder / "enrichment.md").read_text()
        assert "Use only the supplied source content" in (folder / "enrichment.md").read_text()


@pytest.mark.parametrize("a, b, same", [
    ("黑客用 AI 攻击银企直连账户，有企业损失数百万", "黑客用 AI 攻击银企直联账户，有企业损失数百万", True),
    ("朝鲜黑客入侵币安高管电脑", "朝鲜黑客用 AI 入侵币安员工", True),
    ("Coinbase 遭黑客攻击，损失约 8600 万美元", "Antarctic Wallet 确认遭黑客攻击，承诺全额赔偿", False),
    ("Coinbase 遭黑客攻击，损失约 8600 万美元", "Paribu 发布 1358 万美元被盗初报", False),
    ("SK 海力士完成 HBM4E 研发并提前量产", "美光投资 250 亿美元，在纽约州建 HBM 封装厂", False),
])
def test_one_event_in_two_sections_is_recognised(a, b, same):
    assert cards.same_event(a, b) is same


@pytest.mark.parametrize("title, tags, name", [
    ("Butter Network 被攻击，用户需撤销旧授权", "", "安全"),
    ("中国拟禁止制造、销售和存放比特币矿机", "", "监管"),
    ("比特币重回 5 万美元，为两周来最高", "", "市场"),
    ("Scroll 投票通过，转型为私有 AI 网络", "#二层网络", "行业"),
    ("Zcash 基金会要求用户立即转移资产", "#多签 , #安全漏洞", "安全"),
])
def test_crypto_stories_get_a_useful_topic(title, tags, name):
    assert cards.topic(title, tags) == name


def test_every_source_feeds_the_crypto_profile_and_channels_have_readable_names():
    config = json.loads((ROOT / "daily/config.json").read_text())
    sources = config["sources"]
    channels = sources["telegram"]["channels"]
    assert {s["profile"] for s in sources["rss"] + channels} == {"crypto-news"}
    assert {c["channel"] for c in channels} <= set(cards.CHANNELS)
    assert set(config["processing"]["profile_settings"]) == {"crypto-news"}


def test_preview_never_saves_publishes_or_posts():
    text = (ROOT / ".github/workflows/daily-cards.yml").read_text()
    for step in ("Save the edition on its own data branch", "Publish through the single Cloudflare workflow", "Ask for today's news post on X"):
        assert "!inputs.preview" in text.split(f"- name: {step}")[1].split("run:")[0]


def test_cross_section_duplicate_keeps_only_the_higher_ranked_story(tmp_path):
    item = "### [{}](https://a.com/x) ⭐️ {}/10\n\n正文\n\nrss · A · 12月27日 01:00\n\n"
    path = tmp_path / "horizon-2026-12-27-zh.md"
    path.write_text("# 日报\n\n---\n\n## 宏观与市场\n\n" + item.format("黑客用 AI 攻击银企直连账户", 7.0) + "## AI 与科技\n\n" + item.format("黑客用 AI 攻击银企直联账户", 8.0) + item.format("SK 海力士提前量产 HBM4E", 7.0), "utf-8")
    assert [s["title"] for s in cards.load(path)["stories"]] == ["黑客用 AI 攻击银企直联账户", "SK 海力士提前量产 HBM4E"]

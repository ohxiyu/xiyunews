"""发布后核对线上：版本、首页、接口和 Markdown 都要和刚生成的一致。只读。"""
from __future__ import annotations

import json
from pathlib import Path
import sys
import time
from urllib.request import Request, urlopen

SITE = "https://xiyu.news"


def read(path: str, accept: str = "text/html") -> str:
    request = Request(SITE + path, headers={"User-Agent": "xiyunews-verify/1.0", "Cache-Control": "no-cache", "Accept": accept})
    with urlopen(request, timeout=15) as response:
        return response.read(8_000_000).decode()


def same_page(live: str, built: str) -> bool:
    """Cloudflare 会在 </body> 前插入统计代码，除此之外必须一字不差。"""
    end = "</body></html>"
    return built.endswith(end) and live.startswith(built.removesuffix(end)) and live.endswith(end)


def problem(site: Path, commit: str) -> str:
    built = lambda name: (site / name).read_text("utf-8")
    health = json.loads(read("/health"))
    if health.get("source_commit") != commit:
        return f"线上版本是 {health.get('source_commit')}"
    if not same_page(read("/"), built("index.html")):
        return "首页和生成的不一致"
    if read("/", "text/markdown") != built("index.md"):
        return "首页的 Markdown 版不一致"
    for name in ("api/latest.json", "llms.txt", "feed.xml", "sitemap.xml"):
        if read("/" + name) != built(name):
            return f"/{name} 不一致"
    return ""


def main() -> None:
    site, commit = Path(sys.argv[1]), sys.argv[2]
    for left in range(11, -1, -1):
        try:
            found = problem(site, commit)
        except (OSError, ValueError) as error:
            found = str(error)
        if not found:
            print("线上内容与本次生成的一致")
            return
        print(found)
        if left:
            time.sleep(10)
    raise SystemExit("::error::发布后核对没有通过")


if __name__ == "__main__":
    main()

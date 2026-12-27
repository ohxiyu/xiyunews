"""每天核对无人值守的结果：日报、两条推文和触发权限。有问题就开一个 Issue 指派给所有者。只读，不补发。"""
from __future__ import annotations

import json
import os
import subprocess
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.request import Request, urlopen

TITLE = "自动运行异常"
OWNER = "ohxiyu"
NEWS_SINCE, CARD_SINCE = "2026-12-28", "2026-12-27"  # 自动发推从这两天开始
WARN_DAYS = 14


def problems(now: datetime, home: str, news: dict, cards: dict, ready: dict) -> list[str]:
    """定时可能晚几个小时，所以按实际时间决定该核对哪一天。"""
    local = now.astimezone(timezone(timedelta(hours=8)))
    today, yesterday = local.date().isoformat(), (local.date() - timedelta(days=1)).isoformat()
    edition, card = today if local.hour >= 11 else yesterday, today if local.hour >= 21 else yesterday
    found = []
    if f'id="{edition}"' not in home:
        found.append(f"首页没有 {edition} 的日报。常见原因：硅基流动余额不足或密钥失效。查看 xiyu.news Daily Cards 最近一次运行。")
    for name, since, day, receipts in (("新闻推文", NEWS_SINCE, edition, news), ("xiyu999 分享图", CARD_SINCE, card, cards)):
        status = receipts.get("days", {}).get(day, {}).get("status")
        if day >= since and status != "sent":
            found.append(f"{day} 的{name}没有确认发出（{status or '没有回执'}）。先到 X 上看有没有，再查看 xiyu.news X Distribution 最近一次运行。")
    if ready.get("status") != "ready":
        found.append("Cloudflare 触发 GitHub 的权限失效，准点触发会停。需要更换 Worker 的 GITHUB_DISPATCH_TOKEN。")
    elif expires := ready.get("token_expires_at"):
        left = datetime.fromisoformat(expires.replace(" UTC", "+00:00")) - now
        if left < timedelta(days=WARN_DAYS):
            found.append(f"Worker 的 GITHUB_DISPATCH_TOKEN 还有 {max(left.days, 0)} 天到期，到期后准点触发会停。")
    return found


def read(url: str) -> str:
    try:
        with urlopen(Request(url, headers={"User-Agent": "xiyunews-daily-watch/1.0", "Cache-Control": "no-cache"}), timeout=30) as response:
            return response.read(4_000_000).decode()
    except OSError as error:
        print(f"::warning::{url} {error}")
        return ""


def gh(*args: str) -> str:
    return subprocess.run(["gh", *args], check=True, capture_output=True, text=True).stdout


def report(found: list[str]) -> None:
    repo = os.environ["GITHUB_REPOSITORY"]
    issues = json.loads(gh("api", f"repos/{repo}/issues?state=open&creator=github-actions%5Bbot%5D&per_page=50"))
    number = next((i["number"] for i in issues if i["title"] == TITLE), None)
    if found:
        body = "\n".join(f"- {line}" for line in found)
        if number:
            gh("api", f"repos/{repo}/issues/{number}/comments", "-f", f"body={body}")
        else:
            gh("api", f"repos/{repo}/issues", "-f", f"title={TITLE}", "-f", f"body=@{OWNER}\n\n{body}\n\n恢复正常后会自动关闭。", "-f", f"assignees[]={OWNER}")
    elif number:
        gh("api", f"repos/{repo}/issues/{number}/comments", "-f", "body=已恢复正常。")
        gh("api", "-X", "PATCH", f"repos/{repo}/issues/{number}", "-f", "state=closed")


def main() -> None:
    queue = Path(os.environ["QUEUE_DIR"])

    def receipts(name: str) -> dict:
        path = queue / "data" / name
        return json.loads(path.read_text("utf-8")) if path.exists() else {}

    ready = read("https://xiyu.news/ready")
    found = problems(datetime.now(timezone.utc), read("https://xiyu.news/"), receipts("x-news.json"), receipts("x-share-cards.json"), json.loads(ready) if ready else {})
    print("\n".join(found) or "一切正常")
    report(found)


if __name__ == "__main__":
    main()

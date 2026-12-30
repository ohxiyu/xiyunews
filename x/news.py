"""每天出刊后：用首页的标题发一条当日新闻。"""
from __future__ import annotations

import argparse
import asyncio
from datetime import date, datetime, timezone
import hashlib
from pathlib import Path
import re
from zoneinfo import ZoneInfo

from daily.build import load as load_edition

from .client import LIMIT, LINK, Client, weight
from .receipts import check_enabled, load, send_once

RECEIPTS = Path("data/x-news.json")
MIN_ITEMS, MAX_ITEMS = 3, 5
LAST_HOUR = 18  # 晚于这个钟点就不算当日新闻了


def compose(edition: dict) -> str:
    """日期加首页前几条标题，顺序不变，放不下的整条跳过，不截断。"""
    day = date.fromisoformat(edition["date"])
    text, count = f"{day.month} 月 {day.day} 日加密新闻\n", 0
    for story in edition["stories"]:
        title = " ".join(story["title"].split())
        # @ 和 # 会通知或指向没核对过的人；带网址的（CEX.IO 这种名字也算）X 可能整条拒收
        if not title or LINK.search(title) or re.search(r"[@#]", title):
            continue
        line = f"\n{count + 1}. {title}"
        if weight(text + line) > LIMIT:
            continue
        text, count = text + line, count + 1
        if count == MAX_ITEMS:
            break
    if count < MIN_ITEMS:
        raise ValueError(f"Only {count} usable headlines; no roundup today")
    return text


async def deliver(summaries: Path, queue: Path, client: Client, now: datetime | None = None) -> None:
    check_enabled()
    moment = (now or datetime.now(timezone.utc)).astimezone(ZoneInfo("Asia/Shanghai"))
    today = moment.date().isoformat()
    state = load(queue / RECEIPTS)
    if today in state["days"]:
        print(f"Skipped: today's news post already has a {state['days'][today]['status']} receipt.")
        return
    if moment.hour >= LAST_HOUR:
        print("Skipped: too late in the day for a news post.")
        return
    edition = next(summaries.glob(f"*-{today}-zh.md"), None)
    if edition is None:
        print("Skipped: today's edition is not ready.")
        return
    text = compose(load_edition(edition))
    await client.verify()
    receipt = {"source_day": today, "sha256": hashlib.sha256(text.encode()).hexdigest(), "text": text}
    link = await send_once(client, queue, RECEIPTS, state, today, receipt, moment, text=text)
    print(f"Published news for {today}: {link}\n\n{text}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--summaries", type=Path, required=True)
    parser.add_argument("--queue", type=Path, required=True)
    args = parser.parse_args()
    asyncio.run(deliver(args.summaries, args.queue, Client()))


if __name__ == "__main__":
    main()

"""Post one daily news roundup to X from the published edition's own headlines."""
from __future__ import annotations

import argparse
import asyncio
from datetime import date, datetime, timezone
import hashlib
from pathlib import Path
import re
from zoneinfo import ZoneInfo

from daily.build import load

from .models import Config
from .services.x_delivery import TCO_LENGTH, TWEET_LIMIT, XEditionPublisher, _weighted_length
from .x_share_card import load_receipts, send_once
from .x_switch import effective_enabled

RECEIPTS = Path("data/x-news.json")
MIN_ITEMS, MAX_ITEMS = 3, 5
# A roundup that is late by most of a day is no longer news.
LAST_HOUR = 18
# X turns bare domains into links and counts each as a t.co link.
DOMAIN = re.compile(r"[A-Za-z0-9-]+\.[A-Za-z]{2,}")


def weight(text: str) -> int:
    return _weighted_length(text) + TCO_LENGTH * len(DOMAIN.findall(text))


def compose(edition: dict) -> str:
    """Date plus the homepage's top headlines, in homepage order, never shortened mid-sentence."""
    day = date.fromisoformat(edition["date"])
    text, count = f"{day.month} 月 {day.day} 日加密新闻\n", 0
    for story in edition["stories"]:
        title = " ".join(story["title"].split())
        # Links, mentions and tags would notify or point to someone unchecked.
        if not title or re.search(r"https?://|[@#]", title):
            continue
        line = f"\n{count + 1}. {title}"
        if weight(text + line) > TWEET_LIMIT:
            continue
        text, count = text + line, count + 1
        if count == MAX_ITEMS:
            break
    if count < MIN_ITEMS:
        raise ValueError(f"Only {count} usable headlines; no roundup today")
    return text


async def deliver(config: Config, summaries: Path, queue: Path, *, now: datetime | None = None) -> None:
    delivery = config.x_delivery
    if delivery is None or not effective_enabled(delivery.enabled):
        raise RuntimeError("X publishing is disabled")
    moment = (now or datetime.now(timezone.utc)).astimezone(ZoneInfo(config.filtering.daily_timezone))
    local_day = moment.date().isoformat()
    state = load_receipts(queue / RECEIPTS)
    if local_day in state["days"]:
        print(f"Skipped: today's news post already has a {state['days'][local_day]['status']} receipt.")
        return
    if moment.hour >= LAST_HOUR:
        print("Skipped: too late in the day for a news post.")
        return
    edition = next(summaries.glob(f"*-{local_day}-zh.md"), None)
    if edition is None:
        print("Skipped: today's edition is not ready.")
        return
    text = compose(load(edition))
    publisher = XEditionPublisher(delivery)
    if (await publisher.verify_account()).get("status") != "verified":
        raise RuntimeError("Could not verify the expected @ohxiyu account")
    receipt = {"source_day": local_day, "sha256": hashlib.sha256(text.encode()).hexdigest(), "text": text}
    link = await send_once(publisher, text, receipt, queue, RECEIPTS, state, local_day, now=now)
    print(f"Published news for {local_day}: {link}\n\n{text}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("summaries", "queue", "config"):
        parser.add_argument("--" + name, type=Path, required=True)
    args = parser.parse_args()
    asyncio.run(deliver(Config.model_validate_json(args.config.read_text()), args.summaries, args.queue))


if __name__ == "__main__":
    main()

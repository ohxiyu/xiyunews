"""Capture and publish the xiyu999 page's daily share card."""
from __future__ import annotations

import argparse
import asyncio
import base64
from datetime import date, datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import struct
from zoneinfo import ZoneInfo

from ._file_utils import _atomic_write_text
from .models import Config
from .services.x_delivery import XEditionPublisher, X_MAX_IMAGE_BYTES
from .x_queue import push_checkpoint
from .x_switch import effective_enabled

SOURCE = "https://www.xiyu.im/xiyu999.html"
SOURCE_API = "https://www.xiyu.im/api/xiyu999"
RECEIPTS = Path("data/x-share-cards.json")
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"


def iso_day(value: str) -> str:
    if not isinstance(value, str) or date.fromisoformat(value).isoformat() != value:
        raise ValueError("Expected a calendar date in YYYY-MM-DD format")
    return value


def is_current_card(alt: str, source_day: str) -> bool:
    """The page may reword the label, but it must name the index and only this data date."""
    return alt.startswith("xiyu999") and re.findall(r"\d{4}-\d{2}-\d{2}", alt) == [source_day]


def check_png(image: bytes) -> None:
    if not 24 < len(image) <= X_MAX_IMAGE_BYTES or image[:16] != PNG_SIGNATURE + b"\x00\x00\x00\x0dIHDR":
        raise ValueError("The share card is not a valid sized PNG")
    width, height = struct.unpack(">II", image[16:24])
    if not (width >= 1080 and height * 4 == width * 5):
        raise ValueError("The share card has unexpected dimensions")


def capture(output: Path) -> None:
    from playwright.sync_api import sync_playwright

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", chromium_sandbox=True)
        try:
            page = browser.new_page(locale="zh-CN", accept_downloads=False)
            with page.expect_response(lambda response: response.url == SOURCE_API, timeout=30_000) as live:
                navigation = page.goto(SOURCE, wait_until="domcontentloaded", timeout=25_000)
                if navigation is None or not navigation.ok or page.url != SOURCE:
                    raise RuntimeError("The authorized share page is unavailable")
            if not live.value.ok:
                raise RuntimeError("The live share data is unavailable")
            latest = iso_day(live.value.json()["now"]["date"])
            as_of = page.locator(".d-asof").first
            page.wait_for_function(
                "day => document.querySelector('.d-asof')?.textContent >= day",
                arg=latest, timeout=10_000,
            )
            source_day = iso_day(as_of.inner_text().strip())
            if source_day > datetime.now(timezone.utc).date().isoformat():
                raise ValueError("The share page returned a future data date")
            page.locator("#m-plain").click(timeout=10_000)
            page.locator("#share-btn").click(timeout=10_000)
            image = page.locator("#share[open] #sh-img")
            image.wait_for(state="visible", timeout=10_000)
            alt = image.get_attribute("alt") or ""
            if not is_current_card(alt, source_day) or not (image.get_attribute("src") or "").startswith("blob:"):
                raise RuntimeError("The image does not match the page's current data")
            data_url = image.evaluate("""async img => {
                const blob = await (await fetch(img.src)).blob();
                if (blob.type !== "image/png" || blob.size > 5 * 1024 * 1024)
                    throw new Error("Invalid share image");
                return await new Promise((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(reader.result);
                    reader.onerror = reject;
                    reader.readAsDataURL(blob);
                });
            }""")
        finally:
            browser.close()

    image_bytes = base64.b64decode(data_url.partition(",")[2], validate=True)
    check_png(image_bytes)
    output.mkdir(parents=True, exist_ok=True)
    (output / "xiyu999.png").write_bytes(image_bytes)
    _atomic_write_text(output / "card.json", json.dumps({
        "source_day": source_day, "sha256": hashlib.sha256(image_bytes).hexdigest(),
    }))
    print(f"Captured the original xiyu999 share card for {source_day} ({len(image_bytes)} bytes).")


def load_receipts(path: Path) -> dict:
    if not path.exists():
        return {"version": 1, "days": {}}
    state = json.loads(path.read_text(encoding="utf-8"))
    if state.get("version") != 1 or not isinstance(state.get("days"), dict):
        raise ValueError("Unrecognized share-card receipts")
    for day, receipt in state["days"].items():
        iso_day(day)
        iso_day(receipt["source_day"])
        if receipt["status"] not in {"pending", "sent", "unknown", "failed"}:
            raise ValueError("Invalid share-card receipt status")
        if receipt["status"] == "sent" and not str(receipt.get("tweet_id", "")).isdecimal():
            raise ValueError("Missing share-card post ID")
    return state


async def deliver(config: Config, card: Path, queue: Path, *, now: datetime | None = None) -> None:
    delivery = config.x_delivery
    if delivery is None or delivery.mode != "share_card" or not effective_enabled(delivery.enabled):
        raise RuntimeError("Daily share-card publishing is disabled")
    record = json.loads((card / "card.json").read_text())
    source_day = iso_day(record["source_day"])
    image_path = card / "xiyu999.png"
    if image_path.stat().st_size > X_MAX_IMAGE_BYTES:
        raise ValueError("Share card exceeds X's image size limit")
    image = image_path.read_bytes()
    check_png(image)
    if hashlib.sha256(image).hexdigest() != record["sha256"]:
        raise ValueError("Share card differs from the captured image")
    moment = now or datetime.now(timezone.utc)
    local_day = moment.astimezone(ZoneInfo(config.filtering.daily_timezone)).date().isoformat()
    if source_day > moment.astimezone(timezone.utc).date().isoformat():
        raise ValueError("Share card date is in the future")
    path = queue / RECEIPTS
    state = load_receipts(path)
    days = state["days"]
    if local_day in days:
        print(f"Skipped: today's share card already has a {days[local_day]['status']} receipt.")
        return
    if any(receipt["source_day"] >= source_day for receipt in days.values()):
        print(f"Skipped: no newer share card than the saved receipts ({source_day}).")
        return

    publisher = XEditionPublisher(delivery)
    if (await publisher.verify_account()).get("status") != "verified":
        raise RuntimeError("Could not verify the expected @ohxiyu account")
    media_id = await publisher.upload_image(image)
    if now is None and datetime.now(ZoneInfo(config.filtering.daily_timezone)).date().isoformat() != local_day:
        raise RuntimeError("The local date changed before publishing")

    receipt = {"source_day": source_day, "sha256": record["sha256"], "media_id": media_id}
    link = await send_once(publisher, "", receipt, queue, RECEIPTS, state, local_day, now=now)
    print(f"Published xiyu999 {source_day}: {link}")


async def send_once(publisher: XEditionPublisher, text: str, receipt: dict, queue: Path, relative: Path,
                    state: dict, local_day: str, *, now: datetime | None = None) -> str:
    """Save a pending receipt remotely, attempt the post once, then record what X proved."""
    receipt |= {"status": "pending", "attempted_at": (now or datetime.now(timezone.utc)).isoformat()}
    state["days"][local_day] = receipt

    def checkpoint() -> None:
        path = queue / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        _atomic_write_text(path, json.dumps(state, indent=2, sort_keys=True, ensure_ascii=False) + "\n")
        push_checkpoint(queue, relative)

    checkpoint()
    outcome = await publisher.publish_post(text, media_id=receipt.get("media_id"))
    receipt["status"] = outcome.kind if outcome.kind in {"sent", "unknown"} else "failed"
    receipt["detail"] = outcome.detail
    if outcome.kind == "sent":
        receipt["tweet_id"] = outcome.tweet_id
        receipt["sent_at"] = (now or datetime.now(timezone.utc)).isoformat()
    checkpoint()
    if outcome.kind != "sent":
        raise RuntimeError(f"X post {receipt['status']}: {outcome.detail}")
    return f"https://x.com/ohxiyu/status/{outcome.tweet_id}"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    subcommands = parser.add_subparsers(dest="command", required=True)
    subcommands.add_parser("capture").add_argument("--card", type=Path, required=True)
    send = subcommands.add_parser("publish")
    for name in ("card", "queue", "config"):
        send.add_argument("--" + name, type=Path, required=True)
    args = parser.parse_args()
    if args.command == "capture":
        capture(args.card)
    else:
        config = Config.model_validate_json(args.config.read_text())
        asyncio.run(deliver(config, args.card, args.queue))


if __name__ == "__main__":
    main()

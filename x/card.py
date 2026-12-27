"""每晚 8 点：打开 xiyu999 页面，取它自己生成的分享图，发到 X。"""
from __future__ import annotations

import argparse
import asyncio
import base64
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import struct
from zoneinfo import ZoneInfo

from .client import MAX_IMAGE_BYTES, PNG, Client
from .receipts import check_enabled, iso_day, load, send_once

SOURCE = "https://www.xiyu.im/xiyu999.html"
SOURCE_API = "https://www.xiyu.im/api/xiyu999"
RECEIPTS = Path("data/x-share-cards.json")
BEIJING = ZoneInfo("Asia/Shanghai")


def is_current_card(alt: str, source_day: str) -> bool:
    """页面可以改说明文字，但必须写明指数名，而且只出现这一个日期。"""
    return alt.startswith("xiyu999") and re.findall(r"\d{4}-\d{2}-\d{2}", alt) == [source_day]


def check_png(image: bytes) -> None:
    if not 24 < len(image) <= MAX_IMAGE_BYTES or image[:16] != PNG + b"\x00\x00\x00\x0dIHDR":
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
    (output / "card.json").write_text(json.dumps({"source_day": source_day, "sha256": hashlib.sha256(image_bytes).hexdigest()}))
    print(f"Captured the original xiyu999 share card for {source_day} ({len(image_bytes)} bytes).")


async def deliver(card: Path, queue: Path, client: Client, now: datetime | None = None) -> None:
    check_enabled()
    record = json.loads((card / "card.json").read_text())
    source_day, image = iso_day(record["source_day"]), (card / "xiyu999.png").read_bytes()
    check_png(image)
    if hashlib.sha256(image).hexdigest() != record["sha256"]:
        raise ValueError("Share card differs from the captured image")
    moment = now or datetime.now(timezone.utc)
    if source_day > moment.astimezone(timezone.utc).date().isoformat():
        raise ValueError("Share card date is in the future")
    today = moment.astimezone(BEIJING).date().isoformat()
    state = load(queue / RECEIPTS)
    if today in state["days"]:
        print(f"Skipped: today's share card already has a {state['days'][today]['status']} receipt.")
        return
    if any(receipt["source_day"] >= source_day for receipt in state["days"].values()):
        print(f"Skipped: no newer share card than the saved receipts ({source_day}).")
        return
    await client.verify()
    media_id = await client.upload(image)
    if now is None and datetime.now(BEIJING).date().isoformat() != today:
        raise RuntimeError("The local date changed before publishing")
    receipt = {"source_day": source_day, "sha256": record["sha256"], "media_id": media_id}
    link = await send_once(client, queue, RECEIPTS, state, today, receipt, moment, media_id=media_id)
    print(f"Published xiyu999 {source_day}: {link}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["capture", "publish"])
    parser.add_argument("--card", type=Path, required=True)
    parser.add_argument("--queue", type=Path)
    args = parser.parse_args()
    if args.command == "capture":
        capture(args.card)
    else:
        asyncio.run(deliver(args.card, args.queue, Client()))


if __name__ == "__main__":
    main()

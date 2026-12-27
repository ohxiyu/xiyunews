"""发推回执，存在 x-queue 分支。先存“准备发”，再发一次，最后记下结果。有回执就不会再发。"""
from __future__ import annotations

from datetime import date, datetime
import json
import os
from pathlib import Path
import subprocess

from .client import ACCOUNT, Client

BRANCH = "x-queue"


def iso_day(value: str) -> str:
    if date.fromisoformat(value).isoformat() != value:
        raise ValueError("Expected a calendar date in YYYY-MM-DD format")
    return value


def check_enabled() -> None:
    """仓库变量 X_DELIVERY_ENABLED=false 会暂停所有自动推文。"""
    if os.getenv("X_DELIVERY_ENABLED", "").strip() not in {"", "true"}:
        raise RuntimeError("X publishing is paused by X_DELIVERY_ENABLED")


def load(path: Path) -> dict:
    """读不懂的回执直接报错，绝不当成“没发过”。"""
    if not path.exists():
        return {"version": 1, "days": {}}
    state = json.loads(path.read_text("utf-8"))
    if state.get("version") != 1 or not isinstance(state.get("days"), dict):
        raise ValueError("Unrecognized receipts")
    for day, receipt in state["days"].items():
        iso_day(day)
        iso_day(receipt["source_day"])
        if receipt["status"] not in {"pending", "sent", "unknown", "failed"}:
            raise ValueError("Invalid receipt status")
        if receipt["status"] == "sent" and not str(receipt.get("tweet_id", "")).isdecimal():
            raise ValueError("Missing post ID")
    return state


def push(queue: Path, relative: Path) -> None:
    def git(*args: str, check: bool = True) -> int:
        return subprocess.run(["git", "-C", str(queue), *args], check=check, capture_output=True).returncode

    git("add", str(relative))
    if git("diff", "--cached", "--quiet", check=False):
        git("commit", "-m", "chore: checkpoint X delivery")
    # 不强推。推不上去就报错，后面的推文也不会发
    git("push", "origin", f"HEAD:refs/heads/{BRANCH}")


async def send_once(client: Client, queue: Path, relative: Path, state: dict, day: str, receipt: dict, now: datetime,
                    *, text: str = "", media_id: str = "") -> str:
    receipt |= {"status": "pending", "attempted_at": now.isoformat()}
    state["days"][day] = receipt

    def save() -> None:
        path = queue / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(state, indent=2, sort_keys=True, ensure_ascii=False) + "\n", "utf-8")
        push(queue, relative)

    save()
    outcome = await client.post(text, media_id)
    receipt |= {"status": outcome.kind, "detail": outcome.detail}
    if outcome.kind == "sent":
        receipt |= {"tweet_id": outcome.tweet_id, "sent_at": datetime.now(now.tzinfo).isoformat()}
    save()
    if outcome.kind != "sent":
        raise RuntimeError(f"X post {outcome.kind}: {outcome.detail}")
    return f"https://x.com/{ACCOUNT}/status/{outcome.tweet_id}"

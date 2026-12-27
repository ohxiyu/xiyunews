import asyncio
import base64
from datetime import datetime, timedelta, timezone
import hashlib
import json
from pathlib import Path
import struct

import httpx
import pytest

from src import x_share_card
from src.models import Config
from src.services.x_delivery import XEditionPublisher

NOW = datetime(2026, 11, 29, 4, tzinfo=timezone.utc)
IMAGE = x_share_card.PNG_SIGNATURE + b"\x00\x00\x00\x0dIHDR" + struct.pack(">II", 1620, 2025) + b"fixture"


def prepare(tmp_path, monkeypatch, handler):
    config = Config.model_validate_json(Path("data/config.github.json").read_text())
    monkeypatch.delenv("X_DELIVERY_ENABLED", raising=False)
    for key in (
        config.x_delivery.consumer_key_env, config.x_delivery.consumer_secret_env,
        config.x_delivery.access_token_env, config.x_delivery.access_secret_env,
    ):
        monkeypatch.setenv(key, "test-fixture")
    monkeypatch.setattr(x_share_card, "XEditionPublisher",
                        lambda cfg: XEditionPublisher(cfg, transport=httpx.MockTransport(handler)))
    card = tmp_path / "card"
    card.mkdir()
    (card / "xiyu999.png").write_bytes(IMAGE)
    (card / "card.json").write_text(json.dumps({
        "source_day": "2026-11-28", "sha256": hashlib.sha256(IMAGE).hexdigest(),
    }))
    return config, card, tmp_path


@pytest.mark.parametrize("response_code,expected", [(201, "sent"), (503, "unknown")])
def test_publish_uses_checked_image_and_never_repeats_an_attempt(tmp_path, monkeypatch, response_code, expected):
    calls = []
    checkpoints = []

    def push(directory, relative_path):
        state = x_share_card.load_receipts(directory / relative_path)
        checkpoints.append(state["days"]["2026-11-29"]["status"])

    def handler(request):
        calls.append(request.url.path)
        assert request.headers["Authorization"].startswith("OAuth ")
        if request.url.path == "/2/users/me":
            return httpx.Response(200, json={"data": {"id": "100", "username": "ohxiyu"}})
        if request.url.path == "/2/media/upload":
            assert json.loads(request.content) == {
                "media": base64.b64encode(IMAGE).decode(),
                "media_category": "tweet_image",
            }
            return httpx.Response(200, json={"data": {"id": "200"}})
        assert request.url.path == "/2/tweets"
        assert checkpoints == ["pending"]
        assert json.loads(request.content) == {"media": {"media_ids": ["200"]}}
        return httpx.Response(response_code, json={"data": {"id": "300"}})

    config, card, queue = prepare(tmp_path, monkeypatch, handler)
    monkeypatch.setattr(x_share_card, "push_checkpoint", push)
    if expected == "unknown":
        with pytest.raises(RuntimeError, match="unknown"):
            asyncio.run(x_share_card.deliver(config, card, queue, now=NOW))
    else:
        asyncio.run(x_share_card.deliver(config, card, queue, now=NOW))
    for when in (NOW, NOW + timedelta(days=1)):
        asyncio.run(x_share_card.deliver(config, card, queue, now=when))
    assert checkpoints == ["pending", expected]
    assert calls == ["/2/users/me", "/2/media/upload", "/2/tweets"]


def test_failed_remote_checkpoint_prevents_the_post(tmp_path, monkeypatch):
    def handler(request):
        if request.url.path == "/2/users/me":
            return httpx.Response(200, json={"data": {"id": "100", "username": "ohxiyu"}})
        assert request.url.path == "/2/media/upload"
        return httpx.Response(200, json={"data": {"id": "200"}})

    def push(*args):
        raise RuntimeError("queue write rejected")

    config, card, queue = prepare(tmp_path, monkeypatch, handler)
    monkeypatch.setattr(x_share_card, "push_checkpoint", push)
    with pytest.raises(RuntimeError, match="queue write rejected"):
        asyncio.run(x_share_card.deliver(config, card, queue, now=NOW))


@pytest.mark.parametrize("alt,expected", [
    ("xiyu999 2026-12-26 读数 0.62，低估", True),
    ("xiyu999比特币指数 2026-12-26 读数 0.62，低估", True),
    ("xiyu999比特币指数 2026-12-25 读数 0.62，低估", False),
    ("xiyu999比特币指数 2026-12-26 对比 2026-12-25", False),
    ("ahr999 2026-12-26 读数 0.62", False),
    ("", False),
])
def test_card_label_must_name_the_index_and_current_date(alt, expected):
    assert x_share_card.is_current_card(alt, "2026-12-26") is expected

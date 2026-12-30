"""两条自动推文：内容正确、只发一次、出错就停。不联网。"""
import asyncio
import base64
from datetime import datetime, timedelta, timezone
import hashlib
import json
from pathlib import Path
import struct
import subprocess

import httpx
import pytest

from x import card, client, news, receipts

NOW = datetime(2026, 12, 27, 0, 30, tzinfo=timezone.utc)
IMAGE = client.PNG + b"\x00\x00\x00\x0dIHDR" + struct.pack(">II", 1620, 2025) + b"fixture"


@pytest.fixture
def x(tmp_path, monkeypatch):
    """假的 X 和假的回执分支。"""
    class Fake:
        calls, saved = [], []
        username, code = "ohxiyu", 201

        def handle(self, request):
            self.calls.append(request)
            assert request.headers["Authorization"].startswith("OAuth ")
            if request.url.path == "/2/users/me":
                return httpx.Response(200, json={"data": {"id": "100", "username": self.username, "public_metrics": {"followers_count": 9}}})
            if request.url.path == "/2/media/upload":
                assert json.loads(request.content) == {"media": base64.b64encode(IMAGE).decode(), "media_category": "tweet_image"}
                return httpx.Response(200, json={"data": {"id": "200"}})
            assert self.saved == ["pending"], "回执必须先存好"
            if isinstance(self.code, Exception):
                raise self.code
            return httpx.Response(self.code, json={"data": {"id": "300"}})

        def paths(self):
            return [c.url.path.removeprefix("/2/") for c in self.calls]

    fake = Fake()
    fake.calls, fake.saved = [], []
    fake.client = client.Client(httpx.MockTransport(fake.handle))
    monkeypatch.delenv("X_DELIVERY_ENABLED", raising=False)
    for key in ("CONSUMER_KEY", "CONSUMER_SECRET", "ACCESS_TOKEN", "ACCESS_SECRET"):
        monkeypatch.setenv("X_" + key, "test-fixture")
    monkeypatch.setattr(receipts, "push", lambda queue, relative: fake.saved.append(
        receipts.load(queue / relative)["days"]["2026-12-27"]["status"]))
    (tmp_path / "horizon-2026-12-27-zh.md").write_text(
        "# x\n\n## 加密\n\n" + "\n\n".join(f"### [{t}](https://example.com/{i}) ⭐️ {8 - i}.0/10" for i, t in enumerate(["甲", "乙", "丙"])), "utf-8")
    (tmp_path / "xiyu999.png").write_bytes(IMAGE)
    (tmp_path / "card.json").write_text(json.dumps({"source_day": "2026-12-26", "sha256": hashlib.sha256(IMAGE).hexdigest()}))
    return fake


@pytest.mark.parametrize("kind", ["news", "card"])
@pytest.mark.parametrize("code,status", [(201, "sent"), (403, "failed"), (429, "failed"), (503, "unknown"),
                                         (httpx.ConnectError("x"), "failed"), (httpx.ReadTimeout("x"), "unknown")])
def test_each_post_is_attempted_once_whatever_x_answers(x, tmp_path, kind, code, status):
    x.code = code
    deliver = lambda now=NOW: asyncio.run({"news": news, "card": card}[kind].deliver(tmp_path, tmp_path, x.client, now))
    if status == "sent":
        deliver()
    else:
        with pytest.raises(RuntimeError, match=status):
            deliver()
    deliver()
    if kind == "card":
        deliver(NOW + timedelta(days=1))  # 第二天页面还是旧图，也不发
    assert x.saved == ["pending", status]
    assert x.paths() == (["users/me", "tweets"] if kind == "news" else ["users/me", "media/upload", "tweets"])
    assert json.loads(x.calls[-1].content) == ({"text": "12 月 27 日加密新闻\n\n1. 甲\n2. 乙\n3. 丙"} if kind == "news" else {"media": {"media_ids": ["200"]}})


@pytest.mark.parametrize("stop", ["account", "paused", "branch", "receipts", "keys"])
def test_any_doubt_stops_before_posting(x, tmp_path, monkeypatch, stop):
    if stop == "account":
        x.username = "someone"
    elif stop == "paused":
        monkeypatch.setenv("X_DELIVERY_ENABLED", "false")
    elif stop == "branch":
        monkeypatch.setattr(receipts, "push", lambda *args: (_ for _ in ()).throw(RuntimeError("rejected")))
    elif stop == "keys":
        monkeypatch.delenv("X_ACCESS_TOKEN")
    else:
        (tmp_path / "data").mkdir()
        (tmp_path / news.RECEIPTS).write_text('{"version": 1, "days": {"2026-12-26": {"source_day": "2026-12-26", "status": "sent"}}}')
    with pytest.raises((RuntimeError, ValueError)):
        asyncio.run(news.deliver(tmp_path, tmp_path, x.client, NOW))
    assert "tweets" not in x.paths()


@pytest.mark.parametrize("now", [datetime(2026, 12, 27, 11, tzinfo=timezone.utc), datetime(2026, 12, 28, 1, tzinfo=timezone.utc)])
def test_late_or_missing_edition_posts_nothing(x, tmp_path, now):
    asyncio.run(news.deliver(tmp_path, tmp_path, x.client, now))
    assert x.calls == []


def test_receipts_are_pushed_without_force(tmp_path):
    def git(*args, cwd):
        return subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.com", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout
    remote, queue = tmp_path / "remote.git", tmp_path / "queue"
    git("init", "-q", "--bare", str(remote), cwd=tmp_path)
    git("clone", "-q", str(remote), str(queue), cwd=tmp_path)
    git("config", "user.name", "t", cwd=queue)
    git("config", "user.email", "t@example.com", cwd=queue)
    (queue / "data").mkdir()
    for text in ("1", "2"):
        (queue / news.RECEIPTS).write_text(text)
        receipts.push(queue, news.RECEIPTS)
        assert git("show", "x-queue:data/x-news.json", cwd=remote) == text
    receipts.push(queue, news.RECEIPTS)  # 没变化也要确认远端
    git("commit", "-q", "--amend", "-m", "other", cwd=queue)
    with pytest.raises(subprocess.CalledProcessError):
        receipts.push(queue, news.RECEIPTS)


def edition(*titles):
    return {"date": "2026-12-27", "stories": [{"title": t} for t in titles]}


def test_news_keeps_homepage_order_and_whole_headlines():
    assert news.compose(edition("第一条", "长" * 130, "CEX.IO 暂停提现", "第二条", "找 @someone 领奖", "看 https://a.com/x", "第三条", "第四条", "第五条", "第六条")) \
        == "12 月 27 日加密新闻\n\n1. 第一条\n2. 第二条\n3. 第三条\n4. 第四条\n5. 第五条"
    with pytest.raises(ValueError, match="Only 2"):
        news.compose(edition("一", "二"))


def test_length_counts_like_x_and_leaves_room_for_links():
    assert client.weight("ab中文") == 6
    assert client.weight("https://example.com/a-very-long-address-that-x-shortens ok") == 23 + 3
    assert client.weight("Crypto.com") == 33
    assert client.weight(news.compose(edition(*["Coinbase 公布新的储备证明，用户可以自行核对余额"] * 8))) <= 280


@pytest.mark.parametrize("alt,expected", [
    ("xiyu999 2026-12-26 读数 0.62，低估", True), ("xiyu999比特币指数 2026-12-26 读数 0.62，低估", True),
    ("xiyu999比特币指数 2026-12-25 读数 0.62，低估", False), ("xiyu999比特币指数 2026-12-26 对比 2026-12-25", False),
    ("ahr999 2026-12-26 读数 0.62", False), ("", False),
])
def test_card_label_must_name_the_index_and_current_date(alt, expected):
    assert card.is_current_card(alt, "2026-12-26") is expected


def test_oauth_signature_stays_the_same():
    # 固定值来自 2026-12 之前线上使用的实现
    header = client.oauth_header("GET", "https://api.x.com/2/users/me?user.fields=public_metrics", ("ck", "c/s", "at", "a+s"), nonce="fixed", timestamp="1700000000")
    assert 'oauth_signature="0Qd34jV%2FVRq6Z0LeLr5vCRmhDPI%3D"' in header

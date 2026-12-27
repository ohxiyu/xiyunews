"""每日新闻推文：取首页标题、不超长、不重发。不联网。"""
import asyncio
from datetime import datetime, timezone
import json
from pathlib import Path

import httpx
import pytest

from src import x_news, x_share_card
from src.models import Config
from src.services.x_delivery import XEditionPublisher

NOW = datetime(2026, 12, 27, 0, 30, tzinfo=timezone.utc)


def edition(*titles):
    return {"date": "2026-12-27", "stories": [{"title": t} for t in titles]}


def test_post_keeps_homepage_order_and_whole_headlines():
    text = x_news.compose(edition("第一条", "长" * 130, "第二条", "找 @someone 领奖", "第三条", "第四条", "第五条", "第六条"))
    assert text == "12 月 27 日加密新闻\n\n1. 第一条\n2. 第二条\n3. 第三条\n4. 第四条\n5. 第五条"


def test_post_fits_x_even_when_domains_become_links():
    text = x_news.compose(edition(*["Crypto.com 公布新的储备证明，用户可以自行核对余额"] * 8))
    assert x_news.weight(text) <= 280
    assert x_news.weight("Crypto.com") > 23


def test_too_few_headlines_is_not_posted():
    with pytest.raises(ValueError, match="Only 2"):
        x_news.compose(edition("一", "二"))


def prepare(tmp_path, monkeypatch, status=201):
    config = Config.model_validate_json(Path("data/config.github.json").read_text())
    monkeypatch.delenv("X_DELIVERY_ENABLED", raising=False)
    for key in ("CONSUMER_KEY", "CONSUMER_SECRET", "ACCESS_TOKEN", "ACCESS_SECRET"):
        monkeypatch.setenv("X_" + key, "test-fixture")
    calls, checkpoints = [], []

    def handler(request):
        calls.append(request)
        if request.url.path == "/2/users/me":
            return httpx.Response(200, json={"data": {"id": "100", "username": "ohxiyu"}})
        assert checkpoints == ["pending"]
        return httpx.Response(status, json={"data": {"id": "300"}})

    monkeypatch.setattr(x_news, "XEditionPublisher", lambda cfg: XEditionPublisher(cfg, transport=httpx.MockTransport(handler)))
    monkeypatch.setattr(x_share_card, "push_checkpoint", lambda directory, relative: checkpoints.append(
        json.loads((directory / relative).read_text())["days"]["2026-12-27"]["status"]))
    (tmp_path / "horizon-2026-12-27-zh.md").write_text(
        "# x\n\n## 加密\n\n" + "\n\n".join(f"### [{t}](https://example.com/{i}) ⭐️ {8 - i}.0/10" for i, t in enumerate(["甲", "乙", "丙"])), "utf-8")
    return config, calls, checkpoints


@pytest.mark.parametrize("status,result", [(201, "sent"), (503, "unknown"), (403, "failed")])
def test_one_attempt_per_day_whatever_x_answers(tmp_path, monkeypatch, status, result):
    config, calls, checkpoints = prepare(tmp_path, monkeypatch, status)
    if result == "sent":
        asyncio.run(x_news.deliver(config, tmp_path, tmp_path, now=NOW))
    else:
        with pytest.raises(RuntimeError, match=result):
            asyncio.run(x_news.deliver(config, tmp_path, tmp_path, now=NOW))
    asyncio.run(x_news.deliver(config, tmp_path, tmp_path, now=NOW))
    assert checkpoints == ["pending", result]
    assert [c.url.path for c in calls] == ["/2/users/me", "/2/tweets"]
    assert json.loads(calls[1].content) == {"text": "12 月 27 日加密新闻\n\n1. 甲\n2. 乙\n3. 丙"}


@pytest.mark.parametrize("now", [datetime(2026, 12, 27, 11, tzinfo=timezone.utc), datetime(2026, 12, 28, 1, tzinfo=timezone.utc)])
def test_late_or_missing_edition_posts_nothing(tmp_path, monkeypatch, now):
    config, calls, _ = prepare(tmp_path, monkeypatch)
    asyncio.run(x_news.deliver(config, tmp_path, tmp_path, now=now))
    assert calls == []

import io
import json
from datetime import datetime, timezone
from urllib.error import HTTPError

import pytest

from scripts import watch
from scripts.watch import DEPLOY_STEP, problems

HOME = '<section id="2027-01-05"><section id="2027-01-04">'
SENT = {"days": {"2027-01-04": {"status": "sent"}, "2027-01-05": {"status": "sent"}}}
READY = {"status": "ready", "token_expires_at": "2027-06-01 00:00:00 UTC"}

TOKEN = {"status": "active", "expires_on": "2028-01-01T00:00:00Z"}


def at(day, hour):
    return datetime(2027, 1, day, hour, 30, tzinfo=timezone.utc)


@pytest.mark.parametrize("now", [at(5, 3), at(5, 13), at(5, 21)])
def test_healthy_days_are_quiet_even_when_the_check_runs_late(now):
    assert problems(now, HOME, SENT, SENT, READY, TOKEN, {}) == []


def test_morning_check_does_not_expect_the_evening_card_yet():
    cards = {"days": {"2027-01-04": {"status": "sent"}}}
    assert problems(at(5, 3), HOME, SENT, cards, READY, TOKEN, {}) == []
    assert "分享图没有确认发出（没有回执）" in problems(at(5, 13), HOME, SENT, cards, READY, TOKEN, {})[0]


def test_every_silent_failure_is_reported():
    news = {"days": {"2027-01-05": {"status": "unknown"}}}
    found = problems(at(5, 13), "", news, {}, {}, {}, {})
    assert len(found) == 4 and "（unknown）" in found[1] and "权限失效" in found[3]


def test_token_expiry_is_announced_two_weeks_ahead():
    soon = READY | {"token_expires_at": "2027-01-15 00:00:00 UTC"}
    assert "9 天到期" in problems(at(5, 13), HOME, SENT, SENT, soon, TOKEN, {})[0]
    assert problems(at(5, 13), HOME, SENT, SENT, READY | {"token_expires_at": None}, TOKEN, {}) == []


def test_dead_deploy_token_is_named_instead_of_blaming_the_writer():
    failed = {"step": DEPLOY_STEP, "url": "https://example.com/run"}
    found = problems(at(5, 3), "", SENT, SENT, READY, {"status": "invalid"}, failed)
    assert len(found) == 3 and "硅基流动" not in "".join(found)
    assert "令牌失效" in found[1] and DEPLOY_STEP in found[2] and "权限不够" not in found[2]
    assert "权限不够" in problems(at(5, 3), HOME, SENT, SENT, READY, TOKEN, failed)[0]


def test_deploy_token_expiry_is_announced_two_weeks_ahead():
    soon = TOKEN | {"expires_on": "2027-01-15T00:00:00Z"}
    assert "9 天到期" in problems(at(5, 13), HOME, SENT, SENT, READY, soon, {})[0]
    assert problems(at(5, 13), HOME, SENT, SENT, READY, {"status": "active", "expires_on": None}, {}) == []


@pytest.mark.parametrize("answers, expected", [
    ([(401, b'{"success":false}'), (200, b'{"result":{"status":"active"}}')], {"status": "active", "expires_on": None}),
    ([(401, b'{"success":false}'), (401, b'{"success":false}')], {"status": "invalid"}),
    ([(403, b"<html>"), (401, b'{"success":false}')], {}),
    ([(503, b'{"success":false}'), (401, b'{"success":false}')], {}),
])
def test_only_a_clear_refusal_counts_as_a_dead_token(monkeypatch, answers, expected):
    queue = iter(answers)

    def answer(request, timeout):
        code, body = next(queue)
        if code != 200:
            raise HTTPError(request.full_url, code, "", {}, io.BytesIO(body))
        return io.BytesIO(body)

    monkeypatch.setattr(watch, "urlopen", answer)
    assert watch.deploy_token("key", "account") == expected


def test_last_failed_deploy_names_the_step(monkeypatch):
    monkeypatch.setenv("GITHUB_REPOSITORY", "a/b")
    run = {"id": 7, "conclusion": "failure", "html_url": "https://example.com/7"}
    steps = [{"name": "Build", "conclusion": "success"}, {"name": DEPLOY_STEP, "conclusion": "failure"}]
    monkeypatch.setattr(watch, "gh", lambda *a: json.dumps({"jobs": [{"steps": steps}]} if a[1].endswith("/jobs") else {"workflow_runs": [run]}))
    assert watch.failed_deploy() == {"step": DEPLOY_STEP, "url": "https://example.com/7"}
    run["conclusion"] = "success"
    assert watch.failed_deploy() == {}


def test_watched_step_exists_in_the_deploy_workflow():
    assert f"- name: {DEPLOY_STEP}\n" in (watch.Path(__file__).parents[1] / ".github/workflows/deploy.yml").read_text("utf-8")

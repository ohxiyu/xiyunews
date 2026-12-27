from datetime import datetime, timezone

import pytest

from scripts.daily_watch import problems

HOME = '<section id="2027-01-05"><section id="2027-01-04">'
SENT = {"days": {"2027-01-04": {"status": "sent"}, "2027-01-05": {"status": "sent"}}}
READY = {"status": "ready", "token_expires_at": "2027-06-01 00:00:00 UTC"}


def at(day, hour):
    return datetime(2027, 1, day, hour, 30, tzinfo=timezone.utc)


@pytest.mark.parametrize("now", [at(5, 3), at(5, 13), at(5, 21)])
def test_healthy_days_are_quiet_even_when_the_check_runs_late(now):
    assert problems(now, HOME, SENT, SENT, READY) == []


def test_morning_check_does_not_expect_the_evening_card_yet():
    cards = {"days": {"2027-01-04": {"status": "sent"}}}
    assert problems(at(5, 3), HOME, SENT, cards, READY) == []
    assert "分享图没有确认发出（没有回执）" in problems(at(5, 13), HOME, SENT, cards, READY)[0]


def test_every_silent_failure_is_reported():
    news = {"days": {"2027-01-05": {"status": "unknown"}}}
    found = problems(at(5, 13), "", news, {}, {})
    assert len(found) == 4 and "（unknown）" in found[1] and "权限失效" in found[3]


def test_token_expiry_is_announced_two_weeks_ahead():
    soon = READY | {"token_expires_at": "2027-01-15 00:00:00 UTC"}
    assert "9 天到期" in problems(at(5, 13), HOME, SENT, SENT, soon)[0]
    assert problems(at(5, 13), HOME, SENT, SENT, READY | {"token_expires_at": None}) == []

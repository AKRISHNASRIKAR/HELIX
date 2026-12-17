from helix_agent_analytics.planner import date_hint, resolve_date_hint


def test_date_hint_formats():
    assert date_hint("Why did orders fall on October 8?") == (None, 10, 8)
    assert date_hint("revenue drop on 2011-03-31") == (2011, 3, 31)
    assert date_hint("what happened on Nov 9th, 2010") == (2010, 11, 9)
    assert date_hint("drop on 8 October") == (None, 10, 8)
    assert date_hint("Why did revenue drop last week?") is None
    assert date_hint("may revenue drop?") is None


def test_resolve_picks_latest_matching_day():
    days = ["2025-10-08", "2026-10-07", "2026-10-08"]
    assert resolve_date_hint((None, 10, 8), days) == "2026-10-08"
    assert resolve_date_hint((2025, 10, 8), days) == "2025-10-08"
    assert resolve_date_hint((None, 1, 1), days) is None

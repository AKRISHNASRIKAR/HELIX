"""The list_incidents tool (Jira-style tickets) and the incidents fixture."""

import json

import pytest
from app.config import settings
from app.server import build_server, filter_incidents, load_incidents
from mcp.shared.memory import create_connected_server_and_client_session

INCIDENTS = settings.incidents_path
REQUIRED = {"key", "project", "issue_type", "summary", "component", "priority", "status",
            "reporter", "created_at", "resolved_at"}


def test_fixture_shape():
    rows = load_incidents(INCIDENTS)
    assert all(set(r) == REQUIRED for r in rows)
    assert len({r["key"] for r in rows}) == len(rows)
    assert rows == sorted(rows, key=lambda r: r["created_at"])


def test_planted_checkout_incident_follows_the_deploy():
    """OPS-214 is opened on the drop day, after the web-checkout v2.14.0 deploy (08:40)."""
    day = filter_incidents(load_incidents(INCIDENTS), since="2026-10-08", until="2026-10-08")
    assert [r["key"] for r in day] == ["OPS-214", "OPS-215"]
    assert day[0]["component"] == "web-checkout"
    assert day[0]["created_at"] > "2026-10-08T08:40:00Z"


def test_no_tickets_on_the_other_anomaly_days():
    rows = load_incidents(INCIDENTS)
    for quiet in ("2026-07-30", "2026-10-02"):
        assert filter_incidents(rows, since=quiet, until=quiet) == []


def test_filters():
    rows = load_incidents(INCIDENTS)
    assert [r["key"] for r in filter_incidents(rows, component="WEB-CHECKOUT")] == [
        "OPS-192", "OPS-214", "OPS-221"
    ]
    assert [r["key"] for r in filter_incidents(rows, status="in progress")] == ["OPS-221"]
    with pytest.raises(ValueError, match="Invalid timestamp"):
        filter_incidents(rows, since="yesterday")


@pytest.mark.asyncio
async def test_both_tools_over_memory_transport():
    server = build_server(settings.fixture_path, INCIDENTS)
    async with create_connected_server_and_client_session(server) as session:
        names = sorted(t.name for t in (await session.list_tools()).tools)
        assert names == ["list_deployments", "list_incidents"]
        result = await session.call_tool("list_incidents", {"component": "payments"})
        assert not result.isError
        rows = result.structuredContent["result"]
        assert [r["key"] for r in rows] == ["OPS-215"]
        assert json.loads(result.content[0].text) == rows[0]

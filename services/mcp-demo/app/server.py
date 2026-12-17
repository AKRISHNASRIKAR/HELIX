"""The demo MCP server: one FastMCP instance with two tools.

- `list_deployments` over tests/fixtures/deployments.json stands in for a
  deploy tracker, so the Product Agent can line a metric anomaly up against
  deploys through an MCP connection (build spec, section 7).
- `list_incidents` over tests/fixtures/incidents.json stands in for a Jira
  project of incident and bug tickets (Jira-style fields: key, issue_type,
  summary, component, priority, status, reporter, created_at, resolved_at).
  It is demo data, not a connection to a real Jira site.

Neither tool has required arguments, which is what makes the ingestion
service's McpAdapter expose them as the tables `deployments` and `incidents`.
"""

from __future__ import annotations

import json
from datetime import UTC, date, datetime, time, timedelta
from pathlib import Path
from typing import Any

from mcp.server.fastmcp import FastMCP
from starlette.requests import Request
from starlette.responses import JSONResponse

INSTRUCTIONS = (
    "HELIX demo deploy tracker and issue tracker. `list_deployments` returns production "
    "deploys (service, version, deployed_at, status, description, author, commit_sha), "
    "oldest first, optionally filtered by time window and service. `list_incidents` "
    "returns Jira-style incident, bug and task tickets (key, summary, component, priority, "
    "status, created_at, resolved_at), oldest first, optionally filtered by time window, "
    "component and status."
)


def _load_rows(path: Path, what: str) -> list[dict[str, Any]]:
    """Read a JSON array fixture. Raises ValueError with a readable message on a bad file."""
    try:
        rows = json.loads(path.read_text())
    except FileNotFoundError:
        raise ValueError(f"{what} file not found: {path}") from None
    except json.JSONDecodeError as exc:
        raise ValueError(f"{what} file is not valid JSON: {exc.msg}") from None
    if not isinstance(rows, list) or not all(isinstance(r, dict) for r in rows):
        raise ValueError(f"{what} file must be a JSON array of objects.")
    return rows


def load_deployments(path: Path) -> list[dict[str, Any]]:
    """Read the deployments fixture."""
    return _load_rows(path, "Deployments")


def load_incidents(path: Path) -> list[dict[str, Any]]:
    """Read the incidents fixture."""
    return _load_rows(path, "Incidents")


def parse_bound(value: str, *, end: bool) -> datetime:
    """Parse an ISO date or datetime. A bare date as `until` covers that whole day."""
    text = value.strip()
    try:
        if len(text) == 10:
            day = date.fromisoformat(text)
            moment = datetime.combine(day, time.min, tzinfo=UTC)
            return moment + timedelta(days=1) - timedelta(microseconds=1) if end else moment
        moment = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        raise ValueError(
            f"Invalid timestamp {value!r}: use ISO 8601, e.g. 2026-10-08 or 2026-10-08T08:40:00Z"
        ) from None
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


def filter_deployments(
    rows: list[dict[str, Any]],
    since: str | None = None,
    until: str | None = None,
    service: str | None = None,
) -> list[dict[str, Any]]:
    """Rows with `since <= deployed_at <= until` (both inclusive) and a matching
    service (case-insensitive), sorted by deployed_at."""
    lower = parse_bound(since, end=False) if since else None
    upper = parse_bound(until, end=True) if until else None
    wanted = service.strip().lower() if service else None
    out = []
    for row in rows:
        at = parse_bound(str(row.get("deployed_at", "")), end=False)
        if lower and at < lower:
            continue
        if upper and at > upper:
            continue
        if wanted and str(row.get("service", "")).lower() != wanted:
            continue
        out.append(row)
    return sorted(out, key=lambda r: str(r.get("deployed_at", "")))


def filter_incidents(
    rows: list[dict[str, Any]],
    since: str | None = None,
    until: str | None = None,
    component: str | None = None,
    status: str | None = None,
) -> list[dict[str, Any]]:
    """Tickets with `since <= created_at <= until` (both inclusive), a matching
    component and status (case-insensitive), sorted by created_at."""
    lower = parse_bound(since, end=False) if since else None
    upper = parse_bound(until, end=True) if until else None
    wanted_component = component.strip().lower() if component else None
    wanted_status = status.strip().lower() if status else None
    out = []
    for row in rows:
        at = parse_bound(str(row.get("created_at", "")), end=False)
        if lower and at < lower:
            continue
        if upper and at > upper:
            continue
        if wanted_component and str(row.get("component", "")).lower() != wanted_component:
            continue
        if wanted_status and str(row.get("status", "")).lower() != wanted_status:
            continue
        out.append(row)
    return sorted(out, key=lambda r: str(r.get("created_at", "")))


def build_server(fixture_path: Path, incidents_path: Path | None = None) -> FastMCP:
    """A fresh FastMCP instance (one per ASGI app: its session manager runs once)."""
    mcp = FastMCP(
        "helix-mcp-demo",
        instructions=INSTRUCTIONS,
        stateless_http=True,
        json_response=True,
    )

    @mcp.tool()
    def list_deployments(
        since: str | None = None,
        until: str | None = None,
        service: str | None = None,
    ) -> list[dict[str, Any]]:
        """List production deployments, oldest first.

        Args:
            since: Inclusive lower bound, ISO date or datetime (UTC if no offset).
            until: Inclusive upper bound; a bare date covers that whole day.
            service: Only this service (e.g. web-checkout), case-insensitive.
        """
        return filter_deployments(load_deployments(fixture_path), since, until, service)

    if incidents_path is not None:

        @mcp.tool()
        def list_incidents(
            since: str | None = None,
            until: str | None = None,
            component: str | None = None,
            status: str | None = None,
        ) -> list[dict[str, Any]]:
            """List Jira-style incident, bug and task tickets, oldest first.

            Args:
                since: Inclusive lower bound on created_at, ISO date or datetime.
                until: Inclusive upper bound; a bare date covers that whole day.
                component: Only this component (e.g. web-checkout), case-insensitive.
                status: Only this status (e.g. Done, In Progress), case-insensitive.
            """
            return filter_incidents(
                load_incidents(incidents_path), since, until, component, status
            )

    @mcp.custom_route("/health", methods=["GET"])
    async def health(_: Request) -> JSONResponse:
        return JSONResponse({"status": "ok", "service": "mcp-demo"})

    return mcp

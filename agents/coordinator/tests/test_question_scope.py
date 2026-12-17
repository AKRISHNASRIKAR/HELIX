"""The Coordinator answers the question that was asked: a look-ahead question
leads with the forecast, and a question the data cannot answer says so."""

from __future__ import annotations

from datetime import UTC, datetime
from uuid import uuid4

from conftest import DOMAIN, ground_truth_dispatch, make_request
from helix_agent_coordinator import CoordinatorAgent
from helix_contracts import AgentTask, AgentTaskStatus

FORECAST = "Daily revenue is forecast at $33,425.79 on 2026-10-28 (prediction interval)."


def _with_analytics_plan(plan: dict, *, forecast: bool):
    base = ground_truth_dispatch()

    async def dispatch(task: AgentTask) -> AgentTask:
        done = await base(task)
        if done.agent_type.value == "ANALYTICS":
            done.result["plan"] = plan
            if forecast:
                done.result["findings"].append({
                    "id": str(uuid4()), "agentTaskId": str(done.id), "agentType": "ANALYTICS",
                    "analyticsType": "PREDICTIVE", "statement": FORECAST, "confidence": 0.9,
                    "isRootCause": False,
                    "evidenceIds": [done.result["evidence"][0]["id"]],
                })
        return done

    return dispatch


async def test_forecast_question_leads_with_the_forecast_not_a_past_root_cause():
    dispatch = _with_analytics_plan(
        {"metric": "revenue", "forecast": True, "directionHint": None, "targetDate": None},
        forecast=True,
    )
    result = await CoordinatorAgent(dispatch, available_agents=DOMAIN).run_investigation(
        make_request("What will revenue look like next week?")
    )
    assert result.root_cause_finding_id is None
    assert not any(f.is_root_cause for f in result.findings)
    assert result.summary.startswith(f"Forecast: {FORECAST}")
    assert result.status in ("COMPLETED", "PARTIALLY_COMPLETED")


async def test_why_question_with_a_forecast_still_names_the_root_cause():
    dispatch = _with_analytics_plan(
        {"metric": "revenue", "forecast": True, "directionHint": "drop", "targetDate": None},
        forecast=True,
    )
    result = await CoordinatorAgent(dispatch, available_agents=DOMAIN).run_investigation(
        make_request("Why did revenue drop, and what will it be next week?")
    )
    assert result.root_cause_finding_id is not None
    assert result.summary.startswith("Root cause:")


async def test_unanswerable_question_is_reported_plainly():
    reason = (
        "HELIX can't answer this from the connected data: the question is about headcount "
        "or staff, which these sources do not measure."
    )

    async def dispatch(task: AgentTask) -> AgentTask:
        task.started_at = task.completed_at = datetime.now(UTC)
        task.status = AgentTaskStatus.FAILED
        task.error = reason
        task.result = {"toolCalls": [], "plan": None, "unanswerable": True}
        return task

    result = await CoordinatorAgent(dispatch, available_agents=DOMAIN).run_investigation(
        make_request("Why did employee headcount fall?")
    )
    assert result.status == "FAILED"
    assert result.summary == reason
    assert result.findings == []

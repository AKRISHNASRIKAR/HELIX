"""A person's question HELIX cannot answer gets a clear refusal, never a
substituted answer about the biggest revenue anomaly."""

from uuid import uuid4

import pytest
from helix_agent_analytics import AnalyticsAgent, AnalyticsEngineClient
from helix_agent_analytics.planner import (
    UnanswerableQuestionError,
    plan_analysis,
    unsupported_subject,
)
from helix_agent_analytics.testing import FakeAnalyticsEngine, orders_data_source
from helix_contracts import AgentTask, AgentTaskStatus, AgentType, DataSourceContext


def _sources():
    return [DataSourceContext.model_validate(orders_data_source(str(uuid4())))]


def _task(question: str, trigger_context=None) -> AgentTask:
    ctx = {
        "question": question,
        "organizationId": str(uuid4()),
        "dataSources": [orders_data_source(str(uuid4()))],
    }
    if trigger_context is not None:
        ctx["triggerContext"] = trigger_context
    return AgentTask(
        id=uuid4(), investigationId=uuid4(), agentType=AgentType.ANALYTICS,
        status=AgentTaskStatus.QUEUED, objective=question, inputContext=ctx,
    )


def _agent(engine):
    return AnalyticsAgent(AnalyticsEngineClient("http://engine.test", transport=engine.transport))


@pytest.mark.parametrize(
    "question",
    [
        "asdfgh qwerty",
        "What is 2+2?",
        "What is going on?",
        "Why did employee headcount fall?",
        "Why did customer satisfaction drop in March?",
        "Why did our NPS fall?",
        "Why did conversion drop?",
        "Why did website traffic spike?",
        "Why did churn go up?",
        "Why did profit margins shrink?",
    ],
)
def test_strict_plan_refuses_questions_it_cannot_measure(question):
    with pytest.raises(UnanswerableQuestionError, match="can't answer"):
        plan_analysis(question, _sources(), strict=True)


@pytest.mark.parametrize(
    ("question", "metric"),
    [
        ("Why did revenue drop last week?", "revenue"),
        ("Why did refunds spike?", "refunds"),
        ("Why did orders fall on October 8?", "orders"),
        ("What will revenue look like next week?", "revenue"),
        ("Why did revenue drop while shipping costs rose?", "revenue"),
        ("How many active customers did we have?", "customers"),
    ],
)
def test_strict_plan_still_answers_supported_questions(question, metric):
    assert plan_analysis(question, _sources(), strict=True).intent.key == metric


def test_unsupported_subject_respects_word_order():
    assert unsupported_subject("customer satisfaction") == "customer satisfaction or ratings"
    assert unsupported_subject("Why did revenue drop while costs rose?") is None
    assert unsupported_subject("Why did revenue drop?") is None


def test_non_strict_plan_keeps_the_old_fallback():
    # Monitor-triggered runs and the domain agents' helpers still default to revenue.
    assert plan_analysis("What is going on?", _sources()).intent.key == "revenue"


def test_strict_plan_refuses_a_metric_no_table_holds():
    source = orders_data_source(str(uuid4()))
    for table in source["schemas"]:
        table["columns"] = [c for c in table["columns"] if c.get("semanticType") != "identifier"
                            and "customer" not in c["name"]]
    with pytest.raises(UnanswerableQuestionError, match="active customers"):
        plan_analysis("How many active customers did we have?",
                      [DataSourceContext.model_validate(source)], strict=True)


async def test_agent_reports_unanswerable_without_calling_engine():
    engine = FakeAnalyticsEngine()
    done = await _agent(engine).execute(_task("Why did employee headcount fall?"))
    assert done.status == AgentTaskStatus.FAILED
    assert done.result["unanswerable"] is True
    assert "headcount" in done.error
    assert engine.requests == []


async def test_agent_refuses_a_day_outside_the_data():
    # The fake series ends on 2026-10-14; December 1 is not covered.
    done = await _agent(FakeAnalyticsEngine()).execute(
        _task("Why did revenue drop on December 1?")
    )
    assert done.status == AgentTaskStatus.FAILED
    assert done.result["unanswerable"] is True
    assert "December 1" in done.error
    assert "2026-10-14" in done.error


async def test_monitor_trigger_is_not_strict():
    done = await _agent(FakeAnalyticsEngine()).execute(
        _task("Investigate the drop in Checkout health detected on Thursday 2026-10-08",
              trigger_context={"metricKey": "revenue", "direction": "drop"})
    )
    assert done.status == AgentTaskStatus.SUCCEEDED


def test_coordinator_objective_does_not_make_a_question_forward_looking():
    objective = (
        'Answer "Why did revenue drop?": ... forecast it if the question looks ahead, and '
        "report evidence-backed findings."
    )
    plan = plan_analysis("Why did revenue drop?", _sources(), objective, strict=True)
    assert plan.forecast is False
    ahead = plan_analysis("What will revenue look like next week?", _sources(), objective,
                          strict=True)
    assert ahead.forecast is True


async def test_agent_refuses_a_day_outside_the_data_even_with_the_coordinator_objective():
    task = _task("Why did revenue drop on December 1?")
    task.objective = 'Answer "...": forecast it if the question looks ahead.'
    done = await _agent(FakeAnalyticsEngine()).execute(task)
    assert done.result.get("unanswerable") is True

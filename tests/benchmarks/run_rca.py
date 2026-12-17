# ruff: noqa: E501  (long lines are report and table text)
"""Run the root-cause benchmark (rca_scenarios.py output) against a live stack.

For each scenario: a fresh organization and project, the scenario's orders.csv
uploaded, its deploy log served by mcp-demo (the file at --deploy-file is
overwritten, and mcp-demo must be started with MCP_DEMO_FIXTURE_PATH pointing
at it), then the scenario's question. The answer is scored against truth.json:

  date        the root cause's headline day (the first date it states) is the
              incident day; a later "X also dropped on <day>" does not count
  dimension   it names the affected channel / segment / country
  deploy      with a trigger: it names the trigger service and version;
              without one: it names no deployed service at all (no false blame)
  correct     every applicable check above passes

Controls (nothing injected) are scored separately on whether HELIX blames a
deploy anyway and on the severity of what it reports.

Start the stack with HELIX_LLM=off to measure the rules pipeline without
paid API calls, then:

    python3 tests/benchmarks/run_rca.py --api http://localhost:4000 \
        --mcp http://localhost:8006/mcp --deploy-file <path mcp-demo serves>
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
import time
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "evaluation"))
import run_eval  # noqa: E402
from run_eval import Api, finish, setup  # noqa: E402
from scoring import hallucination_report, root_cause_finding  # noqa: E402

SCENARIOS = HERE / "data" / "rca"
RESULTS = HERE / "results"


def connect(api: Api, folder: Path, mcp: str, deploy_file: Path) -> dict:
    run_eval.ORDERS_CSV = folder / "orders.csv"
    has_deploys = (folder / "deployments.json").exists()
    if has_deploys:
        shutil.copyfile(folder / "deployments.json", deploy_file)
    token = api.token
    env = setup(api, mcp if has_deploys else None) if token is None else None
    if env is None:
        # Reuse the signed-in user: a new organization per scenario keeps data sources apart.
        org = api.call("POST", "/organizations", {"name": f"RCA {folder.name}"})
        api.org = org["id"]
        project = api.call("POST", "/projects", {"name": folder.name})
        csv = api.upload_csv(run_eval.ORDERS_CSV, "orders")
        run_eval.wait_for(
            lambda: api.call("GET", f"/data-sources/{csv['id']}")["status"] == "CONNECTED",
            timeout=120,
            what="orders.csv to connect",
        )
        if has_deploys:
            src = api.call(
                "POST",
                "/data-sources",
                {"name": "deployments", "type": "MCP", "config": {"serverUrl": mcp}},
            )
            run_eval.wait_for(
                lambda: api.call("GET", f"/data-sources/{src['id']}")["status"] == "CONNECTED",
                timeout=60,
                what="deployments to connect",
            )
        env = {"projectId": project["id"]}
    return env


DATE = re.compile(r"\d{4}-\d{2}-\d{2}")


def question(truth: dict, dated: bool) -> str:
    """The scenario's question; dated: naming the day the way a person would."""
    text = truth["question"]
    day = truth.get("date") or truth.get("askDate")
    if not dated or not day:
        return text
    d = date.fromisoformat(day)
    return text.rstrip("?") + f" on {d.strftime('%B')} {d.day}?"


def score_statement(truth: dict, statement: str, deploys: list[dict]) -> dict:
    """The accuracy checks, from the root-cause statement alone."""
    low = statement.lower()
    services = {d["service"] for d in deploys}
    named = sorted(s for s in services if s.lower() in low)
    checks: dict[str, bool | None] = {"date": None, "dimension": None, "deploy": None}
    if truth["kind"] != "control":
        dates = truth.get("dates") or [truth["date"]]
        headline = DATE.search(statement)
        checks["date"] = bool(headline) and headline.group() in dates
        if truth.get("value"):
            checks["dimension"] = truth["value"].lower() in low
        if deploys:
            trig = truth.get("trigger")
            if trig:
                checks["deploy"] = trig["service"].lower() in low and trig["version"] in statement
            else:
                checks["deploy"] = not named
    applicable = [v for v in checks.values() if v is not None]
    return {
        "checks": checks,
        "correct": bool(applicable) and all(applicable),
        "servicesNamed": named,
        "blamedDeploy": bool(named),
    }


def score(truth: dict, trace: dict, deploys: list[dict]) -> dict:
    root = root_cause_finding(trace)
    statement = (root or {}).get("statement") or ""
    inv = trace.get("investigation") or {}
    anomalies = [e for e in trace.get("evidence") or [] if (e.get("data") or {}).get("severity")]
    return {
        "status": inv.get("status"),
        "statement": statement,
        "confidence": (root or {}).get("confidence"),
        **score_statement(truth, statement, deploys),
        "severities": sorted({(e.get("data") or {}).get("severity") for e in anomalies} - {None}),
        "hallucination": hallucination_report(trace),
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--api", default="http://localhost:4000")
    parser.add_argument("--mcp", default="http://localhost:8006/mcp")
    parser.add_argument("--deploy-file", type=Path, help="required unless --rescore")
    parser.add_argument("--set", choices=["dev", "test", "holdout", "final"], default="final")
    parser.add_argument("--only", nargs="*", help="scenario ids to run")
    parser.add_argument("--dated", action="store_true",
                        help="ask about the incident's day by name (\"... drop on October 8?\")")
    parser.add_argument(
        "--rescore",
        action="store_true",
        help="re-apply the checks to the saved results instead of running",
    )
    args = parser.parse_args()
    if args.rescore:
        path = RESULTS / f"rca-{args.set}{'-dated' if args.dated else ''}.json"
        rows = json.loads(path.read_text())
        for row in rows:
            folder = SCENARIOS / args.set / row["id"]
            deploys = (
                json.loads((folder / "deployments.json").read_text())
                if (folder / "deployments.json").exists()
                else []
            )
            row.update(score_statement(row["truth"], row["statement"], deploys))
        path.write_text(json.dumps(rows, indent=2) + "\n")
        print(f"rescored {len(rows)} scenarios in {path}")
        return 0
    if args.deploy_file is None:
        parser.error("--deploy-file is required to run scenarios")

    api = Api(args.api)
    results = []
    folders = sorted(p for p in (SCENARIOS / args.set).iterdir() if p.is_dir())
    if args.only:
        folders = [f for f in folders if f.name in args.only]
    for folder in folders:
        truth = json.loads((folder / "truth.json").read_text())
        deploys_path = folder / "deployments.json"
        deploys = json.loads(deploys_path.read_text()) if deploys_path.exists() else []
        started = time.time()
        env = connect(api, folder, args.mcp, args.deploy_file)
        run = finish(
            api,
            api.call(
                "POST",
                "/investigations",
                {"projectId": env["projectId"], "question": question(truth, args.dated)},
            )["id"],
        )
        result = {
            "id": truth["id"],
            "kind": truth["kind"],
            "set": truth["set"],
            "size": truth["size"],
            "realisedEffect": truth.get("realisedEffect"),
            "truth": truth,
            "latencySeconds": run["latencySeconds"],
            "wallSeconds": round(time.time() - started, 1),
            **score(truth, run["trace"], deploys),
        }
        results.append(result)
        print(
            f"{truth['id']:7s} {truth['kind']:14s} {'OK ' if result['correct'] else 'MISS'} "
            f"{result['checks']}  {result['statement'][:110]}"
        )
    RESULTS.mkdir(exist_ok=True)
    name = f"rca-{args.set}{'-dated' if args.dated else ''}.json"
    out = RESULTS / (name if not args.only else "rca-partial.json")
    out.write_text(json.dumps(results, indent=2) + "\n")
    print("wrote", out)
    return 0


if __name__ == "__main__":
    sys.exit(main())

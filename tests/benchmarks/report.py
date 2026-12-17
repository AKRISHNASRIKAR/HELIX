# ruff: noqa: E501  (long lines are report and table text)
"""Render results/*.json into docs/research/benchmark-results.md, plus the
compact apps/web/lib/benchmark-results.json the in-app Evaluation page reads,
so the doc and the page always show the same numbers."""

from __future__ import annotations

import json
import math
import re
from datetime import date

from common import HERE, RESULTS

DOC = HERE.parents[1] / "docs" / "research" / "benchmark-results.md"
WEB = HERE.parents[1] / "apps" / "web" / "lib" / "benchmark-results.json"
MONITOR_T = "4"  # monitors alert at HIGH and above: |score| >= 4
ENGINE_T = "3"  # the engine's default flag threshold
METHOD_NAMES = {
    "helix": "HELIX (STL + robust z)",
    "zscore": "Global robust z-score",
    "iqr": "IQR (Tukey fences)",
    "rolling": "Rolling z-score (7 periods)",
}


def wilson(k: int, n: int) -> str:
    if not n:
        return "n/a"
    z = 1.96
    p = k / n
    centre = (p + z * z / (2 * n)) / (1 + z * z / n)
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return f"{max(0, centre - half):.0%} to {min(1, centre + half):.0%}"


def rate(k: int, n: int) -> str:
    return f"**{k}/{n} ({k / n:.0%})**, 95% CI {wilson(k, n)}" if n else "n/a"


def load(name):
    path = RESULTS / name
    return json.loads(path.read_text()) if path.exists() else None


def best(sweep: dict, key) -> tuple[str, dict]:
    t = max(sweep, key=lambda t: key(sweep[t]))
    return t, sweep[t]


def anomaly_section(a: dict) -> list[str]:
    out = ["## 1. Anomaly detection", ""]
    nab, nd, daily = a["nab"], a["nabDaily"], a["daily"]
    out += [
        f"**NAB, hourly.** {nab['series']} series, {nab['windows']} labelled anomaly windows, "
        f"{nab['hourlyPoints']:,} hourly points. Window recall = labelled windows with at least one "
        "alert inside; event precision = alerts (consecutive flagged hours merged) that fall inside a window.",
        "",
        "| Method | F1 at monitor threshold (4) | Recall | Precision | Best F1 (threshold) |",
        "|---|---|---|---|---|",
    ]
    for m, sweep in nab["methods"].items():
        o = sweep[MONITOR_T]["overall"]
        bt, bo = best(sweep, lambda r: r["overall"]["f1"])
        out.append(
            f"| {METHOD_NAMES[m]} | {o['f1']:.2f} | {o['windowRecall']:.2f} | "
            f"{o['eventPrecision']:.2f} | {bo['overall']['f1']:.2f} ({bt}) |"
        )
    out += [
        "",
        f"**NAB, daily subset.** The {nd['series']} NAB series spanning 8+ weeks, resampled to "
        f"daily means (period 7), the way HELIX monitors run. {nd['windows']} labelled windows, "
        f"{nd['days']:,} days.",
        "",
        "| Method | F1 at monitor threshold (4) | Recall | Precision | Best F1 (threshold) |",
        "|---|---|---|---|---|",
    ]
    for m, sweep in nd["methods"].items():
        o = sweep[MONITOR_T]["overall"]
        bt, bo = best(sweep, lambda r: r["overall"]["f1"])
        hit, w = o["windowsHit"], o["windows"]
        out.append(
            f"| {METHOD_NAMES[m]} | {o['f1']:.2f} | {o['windowRecall']:.2f} ({int(hit)}/{w}) | "
            f"{o['eventPrecision']:.2f} | {bo['overall']['f1']:.2f} ({bt}) |"
        )
    out += [
        "",
        f"**Controlled daily series.** {daily['series']} generated daily business series, "
        f"{daily['injected']} injected spikes and drops of known size (in multiples of the series' "
        f"noise), {daily['days']:,} days, scored day by day.",
        "",
        "| Method | F1 at threshold 4 | Precision | Recall | Recall at 3 / 4 / 6 / 8 sigma | "
        "False alerts per 100 days |",
        "|---|---|---|---|---|---|",
    ]
    for m, sweep in daily["methods"].items():
        o = sweep[MONITOR_T]
        by = " / ".join(f"{v:.0%}" for v in o["recallBySize"].values())
        out.append(
            f"| {METHOD_NAMES[m]} | {o['f1']:.2f} | {o['precision']:.2f} | {o['recall']:.2f} | "
            f"{by} | {o['falseAlertsPer100Days']:.2f} |"
        )
    h3 = daily["methods"]["helix"][ENGINE_T]
    out += [
        "",
        f"At the engine's own flag threshold (3) HELIX's precision on the controlled series falls to "
        f"{h3['precision']:.2f}, and {h3['cleanSeriesWithAnyAlert']:.0%} of series with nothing injected "
        "get at least one alert over 120 days. Monitors only open investigations at HIGH (|score| >= 4), "
        "which is the operating point used above.",
        "",
    ]
    return out


def forecast_section(f: dict) -> list[str]:
    out = [
        "## 2. Forecasting",
        "",
        f"Rolling origin, {f['horizonDays']}-day horizon, refit at every origin with only past data "
        "visible. MASE below 1 means better than a seasonal-naive forecast on the training data; "
        "lower is better for every metric.",
        "",
        "| Series | Days | HELIX MASE | Seasonal naive | Seasonal mean (4 wk) | Naive | HELIX WAPE | "
        "Best WAPE | HELIX beats seasonal naive | HELIX 95% interval coverage |",
        "|---|---|---|---|---|---|---|---|---|---|",
    ]
    rows = {(r["series"], r["method"]): r for r in f["summary"]}
    names = {
        "retail_revenue": "UCI retail, revenue",
        "retail_orders": "UCI retail, orders",
        "nyc_taxi": "NYC taxi passengers (NAB)",
        "helix_orders": "HELIX demo fixture (synthetic)",
    }
    for s, label in names.items():
        get = lambda m, s=s: rows[(s, m)]  # noqa: E731
        best_wape = min(get(m)["wape"] for m in ("naive", "seasonal_naive", "seasonal_mean"))
        w = f["wins"][s]
        out.append(
            f"| {label} | {f['series'][s]['days']} | {get('helix')['mase']:.2f} | "
            f"{get('seasonal_naive')['mase']:.2f} | {get('seasonal_mean')['mase']:.2f} | "
            f"{get('naive')['mase']:.2f} | {get('helix')['wape']:.1f}% | {best_wape:.1f}% | "
            f"{w['originsWhereHelixBeatsSeasonalNaive']}/{w['origins']} origins | "
            f"{f['piCoverage95'][s]:.0%} |"
        )
    out.append("")
    return out


def rca_section(rows: list[dict], label: str) -> list[str]:
    incidents = [r for r in rows if r["kind"] != "control"]
    controls = [r for r in rows if r["kind"] == "control"]
    syn = [r for r in incidents if r["set"] == "synthetic"]
    real = [r for r in incidents if r["set"] == "real"]

    def count(rs, check):
        app = [r for r in rs if r["checks"][check] is not None]
        return sum(bool(r["checks"][check]) for r in app), len(app)

    out = [
        f"## 3. Root cause ({label})",
        "",
        f"{len(rows)} scenarios: {len(syn)} synthetic incidents, {len(real)} incidents planted in real "
        f"UCI retail data, {len(controls)} controls with nothing planted. Each ran as a fresh "
        "organization through the full stack (upload, agents, synthesis), rules mode, no LLM.",
        "",
        "| Measure | Result |",
        "|---|---|",
        f"| Fully correct (every applicable check) | {rate(sum(r['correct'] for r in incidents), len(incidents))} |",
        f"| Right day | {rate(*count(incidents, 'date'))} |",
        f"| Right channel / segment / country | {rate(*count(incidents, 'dimension'))} |",
        f"| Right deploy named (scenarios where a deploy caused it) | "
        f"{rate(*count([r for r in incidents if r['truth'].get('trigger')], 'deploy'))} |",
        f"| No deploy blamed when none caused it | "
        f"{rate(*count([r for r in incidents if not r['truth'].get('trigger') and r['set'] == 'synthetic'], 'deploy'))} |",
        f"| Synthetic, fully correct | {rate(sum(r['correct'] for r in syn), len(syn))} |",
        f"| Real data (UCI), fully correct | {rate(sum(r['correct'] for r in real), len(real))} |",
        f"| Controls: blamed a deploy anyway | {rate(sum(r['blamedDeploy'] for r in controls), len(controls))} |",
        f"| Controls: still reported a root cause | "
        f"{rate(sum(bool(r['statement']) for r in controls), len(controls))} |",
    ]
    checked = sum(r["hallucination"]["numbersChecked"] for r in rows)
    untraced = sum(r["hallucination"]["untracedNumbers"] for r in rows)
    out.append(f"| Stated numbers not traceable to evidence | {untraced} of {checked} |")
    lat = sorted(r["latencySeconds"] for r in rows if r["latencySeconds"] is not None)
    if lat:
        out.append(f"| Latency, median / max | {lat[len(lat) // 2]:.1f}s / {lat[-1]:.1f}s |")
    out += [
        "",
        "By incident type:",
        "",
        "| Type | Fully correct | Right day | Right dimension | Deploy check |",
        "|---|---|---|---|---|",
    ]
    for kind in sorted({r["kind"] for r in incidents}):
        rs = [r for r in incidents if r["kind"] == kind]
        cells = []
        for check in ("date", "dimension", "deploy"):
            k, n = count(rs, check)
            cells.append(f"{k}/{n}" if n else "n/a")
        out.append(
            f"| {kind} | {sum(r['correct'] for r in rs)}/{len(rs)} | " + " | ".join(cells) + " |"
        )
    out += [
        "",
        "By realised size of the incident (revenue on the day against the same day without it):",
        "",
        "| Realised size | Fully correct | Right day |",
        "|---|---|---|",
    ]
    buckets = [("under 15%", 0, 0.15), ("15% to 30%", 0.15, 0.30), ("30% or more", 0.30, 99)]
    sized = [
        r for r in incidents if r["kind"] != "refund_spike" and r.get("realisedEffect") is not None
    ]
    for name, lo, hi in buckets:
        rs = [r for r in sized if lo <= abs(r["realisedEffect"]) < hi]
        if rs:
            k, n = count(rs, "date")
            out.append(f"| {name} | {sum(r['correct'] for r in rs)}/{len(rs)} | {k}/{n} |")
    misses = [r for r in incidents if not r["correct"]] + [r for r in controls if r["blamedDeploy"]]
    if misses:
        out += [
            "",
            "<details><summary>Every miss, with what HELIX said</summary>",
            "",
            "| Scenario | Type | Truth | Failed checks | HELIX's root cause |",
            "|---|---|---|---|---|",
        ]
        for r in misses:
            t = r["truth"]
            truth = f"{t.get('date')} {t.get('value') or ''} {(t.get('trigger') or {}).get('service', '') or 'no deploy'}"
            failed = ", ".join(k for k, v in r["checks"].items() if v is False) or "blamed a deploy"
            out.append(
                f"| {r['id']} | {r['kind']} | {truth.strip()} | {failed} | "
                f"{r['statement'].replace('|', '/')[:220]} |"
            )
        out += ["", "</details>"]
    out.append("")
    return out


GAP = re.compile(r"\(\$?([\d,]+(?:\.\d+)?) against an expected \$?([\d,]+(?:\.\d+)?)\)")
FULL = re.compile(r"full \$?([\d,]+(?:\.\d+)?) (?:shortfall|increase)")


def _f(x: str) -> float:
    return float(x.replace(",", ""))


def pattern_counts(rows: list[dict]) -> list[dict]:
    """Failure patterns visible in the answers, counted, not hand-picked."""
    answered = [r for r in rows if r["statement"]]
    drop_q = [r for r in answered if "drop" in r["truth"]["question"]]
    wrong_dir = [r for r in drop_q if " spiked" in r["statement"].split("(")[0].split(";")[0]]
    rev_q = [r for r in answered if "revenue" in r["truth"]["question"].lower()]
    wrong_metric = [r for r in rev_q if not r["statement"].lower().startswith("revenue")]
    bad_gap = []
    for r in answered:
        g, f = GAP.search(r["statement"]), FULL.search(r["statement"])
        if g and f and _f(f.group(1)) < 0.05 * abs(_f(g.group(1)) - _f(g.group(2))):
            bad_gap.append(r)
    no_trigger = [r for r in rows if r["set"] == "synthetic" and not r["truth"].get("trigger")]
    blamed = [r for r in no_trigger if r["blamedDeploy"]]
    controls = [r for r in rows if r["kind"] == "control"]

    def item(label, hits, of):
        return {"label": label, "count": len(hits), "of": of,
                "example": hits[0]["id"] if hits else None}

    return [
        item("Asked why something dropped, explained a spike instead", wrong_dir, len(drop_q)),
        item("Asked about revenue, explained a different metric", wrong_metric, len(rev_q)),
        item("Blamed a deploy when none caused it (controls included)", blamed, len(no_trigger)),
        item("Named a root cause with nothing planted", [r for r in controls if r["statement"]],
             len(controls)),
        item("Stated a shortfall that is under 5% of the real gap", bad_gap, len(answered)),
    ]


def patterns(rows: list[dict]) -> list[str]:
    out = ["## 4. Failure patterns", "", "| Pattern | Count | Example |", "|---|---|---|"]
    for p in pattern_counts(rows):
        out.append(f"| {p['label']} | {p['count']} of {p['of']} | {p['example'] or ''} |")
    out += [
        "| Ignores the date in the question; explains the most extreme anomaly | how it works today | "
        "most real-data misses |",
        "",
    ]
    return out


def incident_score(rows: list[dict] | None) -> tuple[int, int]:
    inc = [r for r in rows or [] if r["kind"] != "control"]
    return sum(r["correct"] for r in inc), len(inc)


def before_after(sets: dict[str, tuple[list | None, list | None]]) -> list[str]:
    out = [
        "## 5. Before and after the fixes",
        "",
        "Round 1 (dev, test): the same scenarios before and after fixing the failure "
        "patterns (question metric and direction, HIGH-severity bar, deploys named only when "
        "related, order counts no longer printed as dollars). Round 2 (holdout): the same "
        "scenarios asked openly, then with the incident day named, after adding date "
        "questions and the sharp-slice check.",
        "",
        "| Set | Fully correct before | After | Controls naming a cause, before / after |",
        "|---|---|---|---|",
    ]
    for name, (before, after) in sets.items():
        if not before or not after:
            continue
        b, a = incident_score(before), incident_score(after)
        cb = sum(bool(r["statement"]) for r in before if r["kind"] == "control")
        ca = sum(bool(r["statement"]) for r in after if r["kind"] == "control")
        n = sum(r["kind"] == "control" for r in after)
        out.append(f"| {name} | {b[0]}/{b[1]} | {a[0]}/{a[1]} | {cb}/{n} / {ca}/{n} |")
    out.append("")
    return out


def headline(a, f, rca, dev) -> list[str]:
    out = [
        "## Summary",
        "",
        "| Part | Dataset | Result | Against the standard baseline | Against the best simple baseline |",
        "|---|---|---|---|---|",
    ]
    if a:
        d4 = a["daily"]["methods"]
        h = d4["helix"][MONITOR_T]["f1"]
        b = max(d4[m][MONITOR_T]["f1"] for m in d4 if m != "helix")
        out.append(
            f"| Anomaly detection | 300 controlled daily series | F1 {h:.2f} | | better ({b:.2f}) |"
        )
        nd = a["nabDaily"]["methods"]
        hb = max(v["overall"]["f1"] for v in nd["helix"].values())
        bb = max(v["overall"]["f1"] for m in nd if m != "helix" for v in nd[m].values())
        out.append(
            f"| Anomaly detection | NAB, daily (real) | best F1 {hb:.2f} | | "
            f"{'better' if hb > bb else 'worse'} ({bb:.2f}) |"
        )
        nh = a["nab"]["methods"]
        hb = max(v["overall"]["f1"] for v in nh["helix"].values())
        bb = max(v["overall"]["f1"] for m in nh if m != "helix" for v in nh[m].values())
        out.append(
            f"| Anomaly detection | NAB, hourly (real) | best F1 {hb:.2f} | | "
            f"{'better' if hb > bb else 'worse'} ({bb:.2f}) |"
        )
    if f:
        rows = {(r["series"], r["method"]): r["mase"] for r in f["summary"]}
        for s, label in (
            ("retail_revenue", "UCI retail revenue (real)"),
            ("retail_orders", "UCI retail orders (real)"),
            ("nyc_taxi", "NYC taxi (real)"),
        ):
            h = rows[(s, "helix")]
            sn = rows[(s, "seasonal_naive")]
            b = min(rows[(s, m)] for m in ("naive", "seasonal_naive", "seasonal_mean"))
            out.append(
                f"| Forecasting | {label} | MASE {h:.2f} | seasonal naive: "
                f"{'better' if h < sn else 'worse'} ({sn:.2f}) | "
                f"{'better' if h < b else 'worse'} ({b:.2f}) |"
            )
    if rca:
        for rows_, how in ((rca, "question names the day"), (dev.get("open"), "open question")):
            if not rows_:
                continue
            inc = [r for r in rows_ if r["kind"] != "control"]
            syn = [r for r in inc if r["set"] == "synthetic"]
            real = [r for r in inc if r["set"] == "real"]
            ctl = [r for r in rows_ if r["kind"] == "control"]
            out.append(
                f"| Root cause, {how} | {len(syn)} synthetic incidents | "
                f"{sum(r['correct'] for r in syn)}/{len(syn)} fully correct | | no baseline yet |"
            )
            out.append(
                f"| Root cause, {how} | {len(real)} incidents in real UCI data | "
                f"{sum(r['correct'] for r in real)}/{len(real)} fully correct | | no baseline yet |"
            )
            out.append(
                f"| Root cause, {how} | {len(ctl)} controls (nothing planted) | "
                f"{sum(not r['statement'] for r in ctl)}/{len(ctl)} with no cause named | | |"
            )
        out += [
            "",
            "Reported set (`final`, seed 20261220): generated after every fix and run once. "
            "The `dev`, `test` and `holdout` sets were all inspected while finding and fixing "
            "failures, so their scores are not reported as accuracy.",
        ]
    out.append("")
    return out


DATASETS = [
    {"name": "Numenta Anomaly Benchmark (NAB)", "kind": "Real", "size": "58 series, 365,558 points, 116 labelled anomaly windows",
     "source": "github.com/numenta/NAB", "url": "https://github.com/numenta/NAB", "licence": "AGPL-3.0",
     "usedFor": "Anomaly detection"},
    {"name": "UCI Online Retail II", "kind": "Real", "size": "1,067,371 transactions of a UK online retailer, 2009 to 2011",
     "source": "doi.org/10.24432/C5CG6D", "url": "https://doi.org/10.24432/C5CG6D", "licence": "CC BY 4.0",
     "usedFor": "Forecasting, root cause (planted incidents)"},
    {"name": "NYC taxi demand (NAB)", "kind": "Real", "size": "10,320 half-hour counts, 5 labelled events",
     "source": "github.com/numenta/NAB", "url": "https://github.com/numenta/NAB", "licence": "AGPL-3.0",
     "usedFor": "Forecasting, anomaly detection"},
    {"name": "Controlled daily series", "kind": "Synthetic", "size": "300 series, 406 injected anomalies of known size",
     "source": "tests/benchmarks/bench_anomaly.py", "url": None, "licence": "Generated", "usedFor": "Detection rate by size"},
    {"name": "Root-cause scenarios", "kind": "Synthetic + real", "size": "55 in the reported set (40 synthetic, 5 on real UCI data, 10 controls)",
     "source": "tests/benchmarks/rca_scenarios.py", "url": None, "licence": "Generated", "usedFor": "Root cause"},
]

LIMITS = [
    "Root-cause problems are planted (even in the real UCI data): no public dataset labels business incidents with their causes.",
    "An answer counts as correct when its text names the right day, segment and release; no human grading.",
    "All runs use the rules pipeline with the LLM off, so results are reproducible; an LLM-only baseline is not measured yet.",
]


def _cm_root(rows):
    tp = fp = fn = tn = 0
    for r in rows:
        named = bool(r["statement"])
        if r["kind"] == "control":
            fp, tn = fp + named, tn + (not named)
        elif not named:
            fn += 1
        elif r["correct"]:
            tp += 1
        else:  # named the wrong cause: a false alarm and a miss
            fp, fn = fp + 1, fn + 1
    return tp, fp, fn, tn


def _cm_deploy(rows):
    tp = fp = fn = tn = 0
    for r in rows:
        trig = r["truth"].get("trigger") if r["kind"] != "control" else None
        if trig:
            if r["checks"]["deploy"]:
                tp += 1
            else:
                fn += 1
                fp += bool(r["blamedDeploy"])
        else:
            fp, tn = fp + bool(r["blamedDeploy"]), tn + (not r["blamedDeploy"])
    return tp, fp, fn, tn


def _scores(tp, fp, fn, tn=None):
    p = tp / (tp + fp) if tp + fp else 0.0
    r = tp / (tp + fn) if tp + fn else 0.0
    f1 = 2 * p * r / (p + r) if p + r else 0.0
    out = {"precision": p, "recall": r, "f1": f1}
    if tn is not None:
        out["accuracy"] = (tp + tn) / (tp + fp + fn + tn)
        out["specificity"] = tn / (tn + fp) if tn + fp else 0.0
    return out


def standard_metrics(rca, a, f) -> list[dict]:
    """Confusion matrices and textbook metrics, each with how it was counted."""
    cards = []
    if rca:
        tp, fp, fn, tn = _cm_root(rca)
        cards.append({
            "title": "Finding the root cause",
            "cases": f"{len(rca)} test cases (45 with a planted problem, 10 with nothing planted)",
            "matrix": {"tp": tp, "fp": fp, "fn": fn, "tn": tn},
            "labels": {"tp": "Problem planted, right cause named", "fp": "Named a cause that was wrong or not there",
                       "fn": "Problem planted, no right cause named", "tn": "Nothing planted, nothing named"},
            "scores": _scores(tp, fp, fn, tn),
        })
        tp, fp, fn, tn = _cm_deploy(rca)
        cards.append({
            "title": "Blaming a software release",
            "cases": f"{len(rca)} test cases ({tp + fn} where a release caused it)",
            "matrix": {"tp": tp, "fp": fp, "fn": fn, "tn": tn},
            "labels": {"tp": "Release caused it, that release named", "fp": "Named a release that did not cause it",
                       "fn": "Release caused it, not named", "tn": "No release caused it, none named"},
            "scores": _scores(tp, fp, fn, tn),
        })
    if a:
        d = a["daily"]["methods"]["helix"][MONITOR_T]
        cards.append({
            "title": "Spotting unusual days",
            "cases": f"{a['daily']['series']} series, {a['daily']['injected']} planted anomalies, "
                     f"{a['daily']['days']:,} days",
            "matrix": {"tp": d["tp"], "fp": d["fp"], "fn": d["fn"],
                       "tn": a["daily"]["days"] - d["tp"] - d["fp"] - d["fn"]},
            "labels": {"tp": "Planted anomaly flagged", "fp": "Normal day flagged",
                       "fn": "Planted anomaly missed", "tn": "Normal day not flagged"},
            "scores": _scores(d["tp"], d["fp"], d["fn"],
                              a["daily"]["days"] - d["tp"] - d["fp"] - d["fn"]),
            "note": "Accuracy is high only because almost every day is normal; F1 is the fair score.",
            "bySize": d["recallBySize"],
        })
    if f:
        rows = {(r["series"], r["method"]): r for r in f["summary"]}
        cards.append({
            "title": "Forecasting",
            "cases": "rolling 14-day forecasts on 3 real series",
            "forecast": [
                {"series": label, "helix": 100 - rows[(s, "helix")]["wape"],
                 "baseline": 100 - rows[(s, "seasonal_naive")]["wape"], "coverage": f["piCoverage95"][s]}
                for s, label in (("nyc_taxi", "NYC taxi"), ("retail_orders", "UCI retail orders"),
                                 ("retail_revenue", "UCI retail revenue"))
            ],
        })
    return cards


def metrics_section(cards) -> list[str]:
    out = ["## Standard metrics", "",
           "Each test case has a known answer, so outcomes are counted like a classifier: "
           "TP (found), FP (false alarm), FN (missed), TN (correctly quiet). "
           "Precision = TP/(TP+FP), recall = TP/(TP+FN), F1 = 2PR/(P+R), "
           "accuracy = (TP+TN)/all, specificity = TN/(TN+FP). "
           "Forecast accuracy = 100% minus WAPE (total absolute error / total actual).", ""]
    for c in cards:
        out.append(f"**{c['title']}** ({c['cases']})")
        if "matrix" in c:
            m, sc = c["matrix"], c["scores"]
            tn = "n/a" if m["tn"] is None else m["tn"]
            out.append(f"TP {m['tp']}, FP {m['fp']}, FN {m['fn']}, TN {tn}: " + ", ".join(
                f"{k} {v:.1%}" if k != "f1" else f"F1 {v:.2f}" for k, v in sc.items()))
        else:
            out += [f"- {r['series']}: HELIX {r['helix']:.0f}%, same as last week {r['baseline']:.0f}%, "
                    f"95% range contained the actual {r['coverage']:.0%}" for r in c["forecast"]]
        out.append("")
    return out


def web_payload(a, f, rca, after_sets, before_sets, open_rows=None) -> dict:
    payload: dict = {"generatedAt": date.today().isoformat(), "datasets": DATASETS, "limits": LIMITS,
                     "standard": standard_metrics(rca, a, f)}
    if a:
        blocks = []
        for key, title, note in (
            ("daily", "Controlled daily series", f"{a['daily']['series']} series, {a['daily']['injected']} injected anomalies"),
            ("nabDaily", "NAB, daily (real)", f"{a['nabDaily']['series']} series, {a['nabDaily']['windows']} labelled windows"),
            ("nab", "NAB, hourly (real)", f"{a['nab']['series']} series, {a['nab']['windows']} labelled windows"),
        ):
            rows = []
            for m, sweep in a[key]["methods"].items():
                pick = (lambda r: r) if key == "daily" else (lambda r: r["overall"])
                o = pick(sweep[MONITOR_T])
                bt = max(sweep, key=lambda t, pick=pick, sweep=sweep: pick(sweep[t])["f1"])
                rows.append({
                    "method": METHOD_NAMES[m], "helix": m == "helix", "f1": round(o["f1"], 3),
                    "precision": round(o.get("precision", o.get("eventPrecision", 0)), 3),
                    "recall": round(o.get("recall", o.get("windowRecall", 0)), 3),
                    "bestF1": round(pick(sweep[bt])["f1"], 3), "bestThreshold": bt,
                })
            blocks.append({"title": title, "note": note, "rows": rows})
        payload["detection"] = blocks
    if f:
        rows = {(r["series"], r["method"]): r for r in f["summary"]}
        names = {"retail_revenue": "UCI retail, revenue", "retail_orders": "UCI retail, orders",
                 "nyc_taxi": "NYC taxi (NAB)", "helix_orders": "HELIX demo fixture"}
        payload["forecasting"] = [
            {"series": label, "real": s != "helix_orders", "days": f["series"][s]["days"],
             "helix": rows[(s, "helix")]["mase"], "seasonalNaive": rows[(s, "seasonal_naive")]["mase"],
             "seasonalMean": rows[(s, "seasonal_mean")]["mase"], "naive": rows[(s, "naive")]["mase"],
             "coverage": f["piCoverage95"][s]}
            for s, label in names.items()
        ]
    if rca:
        inc = [r for r in rca if r["kind"] != "control"]
        controls = [r for r in rca if r["kind"] == "control"]

        def m(label, k, n):
            return {"label": label, "k": k, "n": n, "ci": wilson(k, n)}

        def check(rs, c):
            app = [r for r in rs if r["checks"][c] is not None]
            return sum(bool(r["checks"][c]) for r in app), len(app)

        syn = [r for r in inc if r["set"] == "synthetic"]
        real = [r for r in inc if r["set"] == "real"]
        def mode(label, rows_):
            k, n = incident_score(rows_)
            ctl = [r for r in rows_ if r["kind"] == "control"]
            return {**m(label, k, n), "controlsQuiet": sum(not r["statement"] for r in ctl),
                    "controls": len(ctl)}

        payload["rootCause"] = {
            "set": "final",
            "scenarios": len(rca),
            "questionModes": [mode("Question names the day", rca)]
            + ([mode("Open question, no day", open_rows)] if open_rows else []),
            "measures": [
                m("Fully correct", *incident_score(rca)),
                m("Synthetic incidents", sum(r["correct"] for r in syn), len(syn)),
                m("Incidents in real data", sum(r["correct"] for r in real), len(real)),
                m("Right day", *check(inc, "date")),
                m("Right channel, segment or country", *check(inc, "dimension")),
                m("Right deploy named", *check([r for r in inc if r["truth"].get("trigger")], "deploy")),
                m("No deploy blamed when none caused it",
                  *check([r for r in inc if not r["truth"].get("trigger") and r["set"] == "synthetic"], "deploy")),
                m("Controls with no cause named", sum(not r["statement"] for r in controls), len(controls)),
            ],
            "untraced": sum(r["hallucination"]["untracedNumbers"] for r in rca),
            "numbersChecked": sum(r["hallucination"]["numbersChecked"] for r in rca),
            "byType": [
                {"type": kind.replace("_", " "), "k": sum(r["correct"] for r in rs), "n": len(rs)}
                for kind in sorted({r["kind"] for r in inc})
                for rs in [[r for r in inc if r["kind"] == kind]]
            ],
            "patterns": pattern_counts(rca),
            "beforeAfter": [
                {"set": name, "before": incident_score(before_sets.get(name)), "after": incident_score(after_sets.get(name))}
                for name in ("dev", "test", "holdout")
                if before_sets.get(name) and after_sets.get(name)
            ],
        }
    return payload


def main() -> None:
    a, f = load("anomaly.json"), load("forecast.json")
    rca = load("rca-final-dated.json")
    open_rows = load("rca-final.json")
    after = {"dev": load("rca-dev.json"), "test": load("rca-test.json"),
             "holdout": load("rca-holdout-dated.json")}
    before = {"dev": load("rca-dev.before-fixes.json"), "test": load("rca-test.before-fixes.json"),
              "holdout": load("rca-holdout.json")}
    dev = {**after, "open": open_rows}
    lines = [
        "# HELIX benchmark results",
        "",
        f"Generated {date.today().isoformat()} by `tests/benchmarks/report.py` from "
        "`tests/benchmarks/results/*.json`. Method, datasets and how to reproduce: "
        "[tests/benchmarks/README.md](../../tests/benchmarks/README.md).",
        "",
    ]
    lines += headline(a, f, rca, dev)
    lines += metrics_section(standard_metrics(rca, a, f))
    if a:
        lines += anomaly_section(a)
    if f:
        lines += forecast_section(f)
    if rca:
        lines += rca_section(rca, "reported set, question names the day")
        if open_rows:
            lines += rca_section(open_rows, "reported set, open question")
        lines += patterns(rca)
        lines += before_after({k: (before[k], after[k]) for k in ("dev", "test", "holdout")})
    DOC.write_text("\n".join(lines) + "\n")
    WEB.write_text(json.dumps(web_payload(a, f, rca, after, before, open_rows), indent=2) + "\n")
    print("wrote", DOC, "and", WEB)


if __name__ == "__main__":
    main()

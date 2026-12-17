# ruff: noqa: E501  (long lines are report and table text)
"""Generate the root-cause benchmark: 50 synthetic + 10 real-data scenarios.

Each scenario is a fresh orders table and deploy log with a known answer,
written to tests/benchmarks/data/rca/<id>/ (orders.csv, deployments.json,
truth.json). Run `run_rca.py` afterwards to score HELIX on all of them.

Three sets, same generator, different seeds. `dev` (20261217) and `test`
(20261218) were both looked at while finding and fixing failures, so their
numbers are shown only for comparison. `holdout` (20261219) was generated
after the first round of fixes and then inspected; `final` (20261220) was
generated after the second round (dated questions, forecast selection) and
is the set whose numbers are reported. Each truth.json records the
realised size of the incident against its own counterfactual (the same day
without the injection), so accuracy can be broken down by how big the
incident actually was, not by the knob that was turned.

Synthetic (seed 20261217, a different generator and seed from the demo
fixture): every scenario gets its own end date, volume, channel mix, segment
mix and noise.

  channel_drop    one channel loses 50-90% of its orders for a day ("Why did revenue drop?")
  orders_drop     same, asked about orders ("Why did orders drop?")
  segment_drop    one customer segment loses 60-90% of its orders for a day
  channel_spike   one channel gets 2-3x its orders for a day (a promotion)
  refund_spike    refund rate jumps to 15-25% for 1-2 days
  control         nothing injected ("Why did revenue drop?"): the honest answer
                  is that no significant drop happened

28 of the 40 incidents have a deploy that caused them (the trigger, on the
service owning the affected channel or segment, 1 to 8 hours before peak
impact). Every scenario, controls included, also has an unrelated decoy
deploy within the 36 hours before the incident day, plus ~35 background
deploys spread over the 90 days.

Real-data (UCI Online Retail II, invoice level, mapped to the same schema
with `country` instead of `channel`): up to 10 windows of 90 days in 2010-2011 (7 qualify)
with no store-closure weekdays (bank holidays, Christmas: any weekday under
30% of the window's median weekday order count disqualifies the window), each
with 40-75% of United Kingdom orders removed on one weekday. Real data has its own noise, gaps and odd days, so
this is the hard set. No deploy log.
"""

from __future__ import annotations

import argparse
import json
import random
import shutil
from datetime import UTC, date, datetime, timedelta

import numpy as np
import pandas as pd
from common import DATA

SEEDS = {"dev": 20261217, "test": 20261218, "holdout": 20261219, "final": 20261220}
DAYS = 90

CHANNEL_SERVICE = {"web": "web-checkout", "mobile": "mobile-api", "partner": "partner-gateway"}
SEGMENT_SERVICE = {
    "enterprise": "enterprise-billing",
    "mid_market": "sales-portal",
    "smb": "self-serve-signup",
}
REFUND_SERVICE = "payments"
DECOYS = ["search", "catalog", "notifications", "recommendations", "email-campaigns"]
AUTHORS = ["carla.m", "dev.r", "sam.k", "priya.n", "tom.w", "lena.b"]
SEGMENT_AMOUNT = {"enterprise": (240.0, 0.30), "mid_market": (110.0, 0.30), "smb": (45.0, 0.30)}

PLAN = [
    ("channel_drop", 14),
    ("orders_drop", 6),
    ("segment_drop", 8),
    ("channel_spike", 6),
    ("refund_spike", 6),
    ("control", 10),
]
QUESTIONS = {
    "channel_drop": "Why did revenue drop?",
    "orders_drop": "Why did orders drop?",
    "segment_drop": "Why did revenue drop?",
    "channel_spike": "Why did revenue spike?",
    "refund_spike": "Why did refunds spike?",
    "control": "Why did revenue drop?",
}


def _iso(ts: datetime) -> str:
    return ts.strftime("%Y-%m-%dT%H:%M:%SZ")


def synthetic(idx: int, kind: str, rng: np.random.Generator, prng: random.Random):
    end = date(2026, 1, 1) + timedelta(days=int(rng.integers(60, 330)))
    start = end - timedelta(days=DAYS - 1)
    base = float(rng.uniform(150, 400))
    trend = float(rng.uniform(-0.001, 0.004))
    weekend = float(rng.uniform(0.6, 0.85))
    channels = list(CHANNEL_SERVICE)
    channel_p = rng.dirichlet([5.5, 3.0, 1.5])
    segments = list(SEGMENT_SERVICE)
    segment_p = rng.dirichlet([1.5, 3.5, 5.0])
    base_refund = float(rng.uniform(0.02, 0.04))

    # Incident day: a weekday in the last five weeks, not the final 2 days.
    while True:
        incident = end - timedelta(days=int(rng.integers(3, 35)))
        if incident.weekday() < 5:
            break
    truth: dict = {
        "id": f"syn-{idx:02d}",
        "kind": kind,
        "question": QUESTIONS[kind],
        "date": incident.isoformat(),
        "set": "synthetic",
    }
    target_channel = target_segment = None
    keep = mult = refund_rate = None
    refund_days = {incident}
    if kind in ("channel_drop", "orders_drop"):
        target_channel = str(rng.choice(channels, p=channel_p))
        keep = float(rng.choice([0.1, 0.25, 0.5]))
        truth.update(
            dimension="channel", value=target_channel, size=f"{1 - keep:.0%} of channel lost"
        )
    elif kind == "segment_drop":
        target_segment = str(rng.choice(["enterprise", "mid_market"]))
        keep = float(rng.choice([0.1, 0.25, 0.4]))
        truth.update(
            dimension="segment", value=target_segment, size=f"{1 - keep:.0%} of segment lost"
        )
    elif kind == "channel_spike":
        target_channel = str(rng.choice(channels, p=channel_p))
        mult = float(rng.choice([2.0, 2.5, 3.0]))
        truth.update(dimension="channel", value=target_channel, size=f"{mult:g}x channel orders")
    elif kind == "refund_spike":
        refund_rate = float(rng.uniform(0.15, 0.25))
        if rng.random() < 0.5:
            refund_days.add(incident + timedelta(days=1))
        truth.update(
            dimension=None,
            value=None,
            size=f"refund rate {refund_rate:.0%}",
            dates=sorted(d.isoformat() for d in refund_days),
        )
    else:
        # A dated question about a control asks about an ordinary weekday.
        truth.update(date=None, dimension=None, value=None, size="none", askDate=incident.isoformat())

    frames, seq = [], 0
    effect_base = effect_delta = 0.0
    for offset in range(DAYS):
        day = start + timedelta(days=offset)
        expected = base * (1 + trend * offset) * (weekend if day.weekday() >= 5 else 1.0)
        n = int(rng.poisson(expected))
        seg = rng.choice(segments, size=n, p=segment_p)
        ch = rng.choice(channels, size=n, p=channel_p)
        if day == incident and mult:
            base_n = n
            extra = int(
                rng.poisson(expected * channel_p[channels.index(target_channel)] * (mult - 1))
            )
            seg = np.concatenate([seg, rng.choice(segments, size=extra, p=segment_p)])
            ch = np.concatenate([ch, np.full(extra, target_channel)])
            n += extra
        med = np.array([SEGMENT_AMOUNT[s][0] for s in seg])
        amount = np.round(med * np.exp(rng.normal(0, 0.3, n)), 2)
        rate = refund_rate if (refund_rate and day in refund_days) else base_refund
        refunded = rng.random(n) < rate
        keep_mask = np.ones(n, dtype=bool)
        if day == incident and keep is not None:
            hit = (ch == target_channel) if target_channel else (seg == target_segment)
            keep_mask = ~hit | (rng.random(n) < keep)
        secs = np.sort(rng.integers(0, 86400, n))
        midnight = datetime(day.year, day.month, day.day, tzinfo=UTC)
        if day == incident:
            if keep is not None:
                effect_base = float(amount.sum())
                effect_delta = -float(amount[~keep_mask].sum())
            elif mult:
                effect_base = float(amount[:base_n].sum())
                effect_delta = float(amount[base_n:].sum())
        frame = pd.DataFrame(
            {
                "created_at": [_iso(midnight + timedelta(seconds=int(s))) for s in secs],
                "customer_id": [f"cus_{c:05d}" for c in rng.integers(1, 6001, n)],
                "segment": seg,
                "channel": ch,
                "amount": amount,
                "status": np.where(refunded, "refunded", "completed"),
            }
        )[keep_mask]
        frame.insert(0, "order_id", [f"ord_{seq + i + 1:06d}" for i in range(len(frame))])
        seq += len(frame)
        frames.append(frame)
    orders = pd.concat(frames, ignore_index=True)
    if effect_base:
        # Revenue on the incident day vs the same day without the injection.
        truth["realisedEffect"] = round(effect_delta / effect_base, 4)
    elif refund_rate:
        on = orders[pd.to_datetime(orders.created_at).dt.date.isin(refund_days)]
        truth["realisedEffect"] = round(float((on.status == "refunded").mean()), 4)

    deploys = background_deploys(prng, start, end, incident)
    peak = datetime(incident.year, incident.month, incident.day, 12, tzinfo=UTC)
    decoy_at = peak - timedelta(hours=prng.randint(14, 44))
    deploys.append(
        deploy(prng, prng.choice(DECOYS), decoy_at, "success", "Routine dependency upgrades")
    )
    has_trigger = kind != "control" and prng.random() < 0.7
    if has_trigger:
        service = (
            CHANNEL_SERVICE.get(target_channel)
            if target_channel
            else SEGMENT_SERVICE.get(target_segment)
            if target_segment
            else REFUND_SERVICE
        )
        at = peak - timedelta(hours=prng.randint(4, 11), minutes=prng.choice([0, 10, 20, 40]))
        trig = deploy(
            prng,
            service,
            at,
            "rolled_back" if kind != "channel_spike" else "success",
            "Launch promotion banner and discount codes"
            if kind == "channel_spike"
            else "New payment and validation flow",
        )
        deploys.append(trig)
        truth["trigger"] = {"service": service, "version": trig["version"]}
    else:
        truth["trigger"] = None
    truth["decoy"] = deploys[-2 if has_trigger else -1]["service"]
    deploys.sort(key=lambda d: d["deployed_at"])
    for i, d in enumerate(deploys):
        d["id"] = f"dep_{i + 1:04d}"
    return orders, deploys, truth


def background_deploys(prng: random.Random, start: date, end: date, incident: date):
    quiet_lo = datetime(incident.year, incident.month, incident.day, tzinfo=UTC) - timedelta(
        hours=48
    )
    quiet_hi = quiet_lo + timedelta(hours=96)
    services = (
        list(CHANNEL_SERVICE.values()) + list(SEGMENT_SERVICE.values()) + [REFUND_SERVICE] + DECOYS
    )
    out = []
    while len(out) < 35:
        day = start + timedelta(days=prng.randint(0, DAYS - 1))
        at = datetime(
            day.year,
            day.month,
            day.day,
            prng.randint(8, 17),
            prng.choice([0, 10, 20, 30, 40, 50]),
            tzinfo=UTC,
        )
        if day.weekday() >= 5 or quiet_lo <= at < quiet_hi:
            continue
        out.append(deploy(prng, prng.choice(services), at, "success", "Maintenance release"))
    return out


def deploy(prng: random.Random, service: str, at: datetime, status: str, description: str) -> dict:
    return {
        "id": "",
        "service": service,
        "version": f"v{prng.randint(1, 9)}.{prng.randint(0, 30)}.{prng.randint(0, 9)}",
        "environment": "production",
        "deployed_at": _iso(at),
        "author": prng.choice(AUTHORS),
        "description": description,
        "status": status,
        "commit_sha": f"{prng.getrandbits(160):040x}",
    }


def real_data(rng: np.random.Generator):
    retail = pd.read_pickle(DATA / "retail" / "retail.pkl")
    retail = retail[retail["Quantity"] != 0]
    retail["line"] = (retail["Quantity"] * retail["Price"]).abs()
    invoices = (
        retail.groupby("Invoice")
        .agg(
            created_at=("InvoiceDate", "first"),
            customer_id=("Customer ID", "first"),
            country=("Country", "first"),
            amount=("line", "sum"),
        )
        .reset_index()
    )
    invoices["status"] = np.where(
        invoices["Invoice"].astype(str).str.startswith("C"), "refunded", "completed"
    )
    invoices["customer_id"] = invoices["customer_id"].map(
        lambda c: "guest" if pd.isna(c) else f"cus_{int(c)}"
    )
    invoices["day"] = invoices["created_at"].dt.date
    out = []
    counts = invoices.groupby("day").size()
    first, last = date(2010, 3, 1), date(2011, 11, 30)
    clean_ends = []
    end = first + timedelta(days=DAYS - 1)
    while end <= last:
        days = pd.date_range(end - timedelta(days=DAYS - 1), end).date
        weekday_counts = pd.Series([counts.get(d, 0) for d in days if d.weekday() < 5])
        if weekday_counts.min() >= 0.3 * weekday_counts.median():
            clean_ends.append(end)
        end += timedelta(days=1)
    # Up to ten windows whose ends are at least 14 days apart, so scenarios overlap less.
    chosen: list[date] = []
    for pick in rng.permutation(len(clean_ends)):
        if all(abs((clean_ends[pick] - c).days) >= 14 for c in chosen):
            chosen.append(clean_ends[pick])
        if len(chosen) == 10:
            break
    for i, end in enumerate(sorted(chosen)):
        start = end - timedelta(days=DAYS - 1)
        window = invoices[(invoices.day >= start) & (invoices.day <= end)].copy()
        while True:
            incident = end - timedelta(days=int(rng.integers(3, 35)))
            if incident.weekday() < 5 and (window.day == incident).sum() > 20:
                break
        keep = float(rng.choice([0.25, 0.4, 0.6]))
        hit = (window.day == incident) & (window.country == "United Kingdom")
        removed = hit & (rng.random(len(window)) >= keep)
        day_total = float(window.loc[window.day == incident, "amount"].sum())
        effect = -float(window.loc[removed, "amount"].sum()) / day_total
        window = window[~removed]
        orders = pd.DataFrame(
            {
                "order_id": window["Invoice"].astype(str),
                "created_at": window["created_at"].dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "customer_id": window["customer_id"],
                "country": window["country"],
                "amount": window["amount"].round(2),
                "status": window["status"],
            }
        )
        truth = {
            "id": f"uci-{i + 1:02d}",
            "kind": "country_drop",
            "set": "real",
            "question": "Why did revenue drop?",
            "date": incident.isoformat(),
            "dimension": "country",
            "value": "United Kingdom",
            "size": f"{1 - keep:.0%} of UK orders removed",
            "realisedEffect": round(effect, 4),
            "trigger": None,
            "decoy": None,
        }
        out.append((orders, None, truth))
    return out


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--set", choices=sorted(SEEDS), default="final")
    which = parser.parse_args().set
    out_dir = DATA / "rca" / which
    if out_dir.exists():
        shutil.rmtree(out_dir)
    rng = np.random.default_rng(SEEDS[which])
    prng = random.Random(SEEDS[which])
    scenarios = []
    idx = 0
    for kind, count in PLAN:
        for _ in range(count):
            idx += 1
            scenarios.append(synthetic(idx, kind, rng, prng))
    scenarios += real_data(rng)
    for orders, deploys, truth in scenarios:
        truth["benchmarkSet"] = which
        folder = out_dir / truth["id"]
        folder.mkdir(parents=True)
        orders.to_csv(folder / "orders.csv", index=False)
        if deploys is not None:
            (folder / "deployments.json").write_text(json.dumps(deploys, indent=2) + "\n")
        (folder / "truth.json").write_text(json.dumps(truth, indent=2) + "\n")
    kinds = pd.Series([t["kind"] for _, _, t in scenarios]).value_counts().to_dict()
    print(f"wrote {len(scenarios)} {which} scenarios to {out_dir}: {kinds}")


if __name__ == "__main__":
    main()

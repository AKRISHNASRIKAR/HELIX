# ruff: noqa: E501  (long lines are report and table text)
"""Anomaly-detection benchmark: HELIX's detector against classical baselines.

Part A, Numenta Anomaly Benchmark (NAB): 58 public series (real web traffic,
AWS CloudWatch metrics, ad-exchange metrics, tweet volumes, known-cause
incidents, artificial), 116 labelled anomaly windows, labelled by NAB's
authors, not by us. Each series is resampled to hourly means (period 24), the
granularity closest to the business metrics HELIX monitors.

  - Window recall: share of labelled windows with at least one flag inside.
  - Event precision: consecutive flagged hours are merged into one alert
    event; precision is the share of alert events that overlap a window.

Part B, NAB daily subset: the 11 NAB series spanning at least 8 weeks (NYC
taxi demand, ad-exchange CPC/CPM, machine temperatures, traffic, CPU),
resampled to daily means with period 7, the way HELIX monitors run. 29 of
their labelled windows survive at day resolution. Same two metrics.

Part C, controlled daily series: 300 generated daily business series (trend,
weekly seasonality, multiplicative noise) with 0 to 3 injected spikes or drops
of known size, scored day by day, so recall can be broken down by how large
the anomaly is relative to the noise. These are not the orders fixture.

Methods (all at the same threshold unless sweeping):
  helix      helix_anomaly.detect(method="auto"): STL residual robust z-score
  zscore     global robust z-score (median / MAD)
  iqr        Tukey fences
  rolling    trailing-window z-score (mean / std of the previous 7 periods)

Caveat, stated in the results: detection is offline (the whole series is
visible), while NAB's official score rewards early online detection, so these
numbers are not comparable to the NAB leaderboard score.
"""

from __future__ import annotations

import json
import time
import warnings

import numpy as np
import pandas as pd
from common import NAB_DIR, prf, require, write_json
from helix_anomaly import detect

warnings.simplefilter("ignore")
METHODS = ("helix", "zscore", "iqr", "rolling")
THRESHOLDS = (3.0, 4.0, 5.0, 6.0, 8.0)


def flags(values: pd.Series, method: str, threshold: float, period: int) -> np.ndarray:
    if method == "rolling":
        window = 7 * period
        prev = values.shift(1)
        mean = prev.rolling(window, min_periods=period).mean()
        std = prev.rolling(window, min_periods=period).std()
        z = ((values - mean) / std.replace(0, np.nan)).fillna(0.0)
        return np.abs(z.to_numpy()) >= threshold
    name = {"helix": "auto", "zscore": "zscore", "iqr": "iqr"}[method]
    result = detect(values.reset_index(drop=True), method=name, threshold=threshold, period=period)
    out = np.zeros(len(values), dtype=bool)
    out[[a.index for a in result.anomalies]] = True
    return out


def events(flagged: np.ndarray) -> list[tuple[int, int]]:
    """Merge consecutive flagged indices into (start, end) inclusive events."""
    idx = np.flatnonzero(flagged)
    if idx.size == 0:
        return []
    out, start, prev = [], idx[0], idx[0]
    for i in idx[1:]:
        if i > prev + 1:
            out.append((start, prev))
            start = i
        prev = i
    out.append((start, prev))
    return out


# --- Part A: NAB -------------------------------------------------------------


def load_nab(freq: str = "h", min_days: int = 0):
    """NAB series resampled to `freq` means; only series spanning >= min_days."""
    labels = json.loads(require(NAB_DIR / "labels" / "combined_windows.json").read_text())
    series = []
    for key, windows in sorted(labels.items()):
        df = pd.read_csv(NAB_DIR / "data" / key, parse_dates=["timestamp"])
        if (df.timestamp.max() - df.timestamp.min()).days < min_days:
            continue
        hourly = df.set_index("timestamp")["value"].resample(freq).mean()
        hourly = hourly.interpolate(limit_direction="both")
        spans = []
        for start, end in windows:
            s, e = pd.Timestamp(start).floor(freq), pd.Timestamp(end).ceil(freq)
            mask = (hourly.index >= s) & (hourly.index <= e)
            if mask.any():
                spans.append((int(np.argmax(mask)), int(len(mask) - 1 - np.argmax(mask[::-1]))))
        series.append(
            {"key": key, "category": key.split("/")[0], "values": hourly, "windows": spans}
        )
    return series


def score_nab(series, method: str, threshold: float, period: int = 24):
    hit = windows = true_events = all_events = 0
    per_category: dict[str, list[int]] = {}
    for s in series:
        flagged = flags(s["values"], method, threshold, period)
        evs = events(flagged)
        inside = sum(any(a <= we and b >= ws for ws, we in s["windows"]) for a, b in evs)
        caught = sum(flagged[ws : we + 1].any() for ws, we in s["windows"])
        hit += caught
        windows += len(s["windows"])
        true_events += inside
        all_events += len(evs)
        c = per_category.setdefault(s["category"], [0, 0, 0, 0])
        c[0] += caught
        c[1] += len(s["windows"])
        c[2] += inside
        c[3] += len(evs)

    def summary(h, w, t, a):
        precision = t / a if a else 0.0
        recall = h / w if w else 0.0
        f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
        return {
            "windowRecall": recall,
            "eventPrecision": precision,
            "f1": f1,
            "windowsHit": h,
            "windows": w,
            "alertEvents": a,
            "alertEventsInWindows": t,
        }

    return summary(hit, windows, true_events, all_events), {
        k: summary(*v) for k, v in sorted(per_category.items())
    }


# --- Part B: controlled daily series -----------------------------------------


def generate_daily(n_series: int = 300, days: int = 120, seed: int = 20261217):
    rng = np.random.default_rng(seed)
    out = []
    for _ in range(n_series):
        level = rng.uniform(100, 10_000)
        trend = rng.uniform(-0.002, 0.004)
        weekend = rng.uniform(0.6, 0.95)
        noise = rng.choice([0.05, 0.08, 0.12])
        t = np.arange(days)
        dow = (t + rng.integers(0, 7)) % 7
        base = level * (1 + trend) ** t * np.where(dow >= 5, weekend, 1.0)
        values = base * np.exp(rng.normal(0, noise, days))
        injected = []
        k = rng.choice([0, 1, 2, 3], p=[0.2, 0.4, 0.25, 0.15])
        candidates = list(range(14, days - 3))
        for _ in range(k):
            day = int(rng.choice(candidates))
            candidates = [c for c in candidates if abs(c - day) >= 7]
            sigmas = float(rng.choice([3, 4, 6, 8]))
            sign = rng.choice([-1, 1])
            factor = np.exp(sign * sigmas * noise)
            values[day] = base[day] * factor
            injected.append(
                {"day": day, "sigmas": sigmas, "direction": "spike" if sign > 0 else "drop"}
            )
            if not candidates:
                break
        out.append({"values": pd.Series(values), "injected": injected})
    return out


def score_daily(series, method: str, threshold: float):
    tp = fp = fn = 0
    by_size: dict[float, list[int]] = {}
    clean_series = clean_with_alert = 0
    for s in series:
        flagged = flags(s["values"], method, threshold, 7)
        truth = {a["day"] for a in s["injected"]}
        for a in s["injected"]:
            hit = bool(flagged[a["day"]])
            bucket = by_size.setdefault(a["sigmas"], [0, 0])
            bucket[0] += hit
            bucket[1] += 1
        caught = sum(bool(flagged[d]) for d in truth)
        tp += caught
        fn += len(truth) - caught
        fp += int(flagged.sum()) - caught
        if not truth:
            clean_series += 1
            clean_with_alert += bool(flagged.any())
    result = prf(tp, fp, fn)
    result["recallBySize"] = {f"{k:g} sigma": v[0] / v[1] for k, v in sorted(by_size.items())}
    result["cleanSeriesWithAnyAlert"] = clean_with_alert / clean_series if clean_series else None
    result["falseAlertsPer100Days"] = 100 * fp / sum(len(s["values"]) for s in series)
    return result


def main() -> None:
    started = time.time()
    nab = load_nab()
    nab_daily = load_nab("D", min_days=56)
    daily = generate_daily()
    report = {
        "nab": {
            "series": len(nab),
            "windows": sum(len(s["windows"]) for s in nab),
            "hourlyPoints": int(sum(len(s["values"]) for s in nab)),
            "methods": {},
        },
        "nabDaily": {
            "series": len(nab_daily),
            "windows": sum(len(s["windows"]) for s in nab_daily),
            "days": int(sum(len(s["values"]) for s in nab_daily)),
            "methods": {},
        },
        "daily": {
            "series": len(daily),
            "injected": sum(len(s["injected"]) for s in daily),
            "days": int(sum(len(s["values"]) for s in daily)),
            "methods": {},
        },
    }
    for method in METHODS:
        sweep_nab, sweep_nab_daily, sweep_daily = {}, {}, {}
        for threshold in THRESHOLDS:
            overall, by_cat = score_nab(nab, method, threshold)
            sweep_nab[f"{threshold:g}"] = {"overall": overall, "byCategory": by_cat}
            nd, nd_cat = score_nab(nab_daily, method, threshold, period=7)
            sweep_nab_daily[f"{threshold:g}"] = {"overall": nd, "byCategory": nd_cat}
            sweep_daily[f"{threshold:g}"] = score_daily(daily, method, threshold)
            print(
                f"{method:8s} t={threshold:<3g} NAB F1 {overall['f1']:.3f} "
                f"(R {overall['windowRecall']:.2f} P {overall['eventPrecision']:.2f})  "
                f"NAB-daily F1 {nd['f1']:.3f} (R {nd['windowRecall']:.2f} P {nd['eventPrecision']:.2f})  "
                f"daily F1 {sweep_daily[f'{threshold:g}']['f1']:.3f}"
            )
        report["nab"]["methods"][method] = sweep_nab
        report["nabDaily"]["methods"][method] = sweep_nab_daily
        report["daily"]["methods"][method] = sweep_daily
    report["seconds"] = round(time.time() - started, 1)
    print("wrote", write_json("anomaly.json", report))


if __name__ == "__main__":
    main()

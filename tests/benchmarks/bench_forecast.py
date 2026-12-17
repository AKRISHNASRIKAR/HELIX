# ruff: noqa: E501  (long lines are report and table text)
"""Forecasting benchmark: HELIX's forecaster against standard naive baselines.

Rolling-origin evaluation (Hyndman and Athanasopoulos, FPP3 section 5.10):
for each origin, fit on everything before it, forecast the next 14 days,
compare to what actually happened. Nothing after the origin is visible.

Series (all daily, weekly period 7):
  retail_revenue   UCI Online Retail II, sum(Quantity * Price) per day,
                   cancellations (invoice "C...") excluded. Real data.
  retail_orders    UCI Online Retail II, distinct invoices per day. Real data.
  nyc_taxi         NAB realKnownCause/nyc_taxi.csv, passengers per day. Real data.
  helix_orders     tests/fixtures/orders.csv daily revenue (our synthetic fixture,
                   for reference only).

Days with no transactions (the UK retailer is closed most Saturdays and over
Christmas) are kept as zeros, because a forecaster has to handle them.

Methods:
  helix            helix_forecasting.forecast(method="auto"): ETS vs ARIMA picked
                   by its own internal backtest, exactly as the product runs it
  naive            tomorrow = today
  seasonal_naive   same weekday last week (the standard baseline for weekly data)
  seasonal_mean    mean of the same weekday over the last 4 weeks

Metrics:
  MASE   mean absolute error / in-sample MAE of the seasonal-naive forecast
         (Hyndman and Koehler 2006). < 1 beats seasonal naive on the training data.
  WAPE   sum |error| / sum |actual|; defined even with zero days.
  sMAPE  symmetric MAPE, for comparison with the M4 competition.
  PI cov share of actuals inside HELIX's 95% prediction interval (should be ~95%).
"""

from __future__ import annotations

import time
import warnings

import numpy as np
import pandas as pd
from common import DATA, NAB_DIR, require, write_json
from helix_forecasting import forecast

warnings.simplefilter("ignore")
HORIZON = 14
PERIOD = 7
ROOT = DATA.parents[2]


def retail_frame() -> pd.DataFrame:
    cache = DATA / "retail" / "retail.pkl"
    if cache.exists():
        return pd.read_pickle(cache)
    sheets = pd.read_excel(require(DATA / "retail" / "online_retail_II.xlsx"), sheet_name=None)
    frame = pd.concat(sheets.values(), ignore_index=True)
    frame.to_pickle(cache)
    return frame


def daily_index(s: pd.Series) -> pd.Series:
    full = pd.date_range(s.index.min(), s.index.max(), freq="D")
    return s.reindex(full, fill_value=0.0).astype(float)


def load_series() -> dict[str, pd.Series]:
    retail = retail_frame()
    retail = retail[~retail["Invoice"].astype(str).str.startswith("C") & (retail["Quantity"] > 0)]
    day = retail["InvoiceDate"].dt.floor("D")
    revenue = (retail["Quantity"] * retail["Price"]).groupby(day).sum()
    orders = retail.groupby(day)["Invoice"].nunique()

    taxi = pd.read_csv(
        require(NAB_DIR / "data" / "realKnownCause" / "nyc_taxi.csv"), parse_dates=["timestamp"]
    )
    taxi = taxi.set_index("timestamp")["value"].resample("D").sum()

    fixture = pd.read_csv(ROOT / "tests" / "fixtures" / "orders.csv", parse_dates=["created_at"])
    fixture = fixture.groupby(fixture["created_at"].dt.tz_convert(None).dt.floor("D"))[
        "amount"
    ].sum()

    return {
        "retail_revenue": daily_index(revenue),
        "retail_orders": daily_index(orders.astype(float)),
        "nyc_taxi": daily_index(taxi)[1:-1],  # first and last days are partial
        "helix_orders": daily_index(fixture),
    }


def origins(series: pd.Series, count: int, step: int) -> list[int]:
    last = len(series) - HORIZON
    return sorted(last - i * step for i in range(count) if last - i * step >= 8 * PERIOD)


def baseline(train: np.ndarray, method: str) -> np.ndarray:
    h = np.arange(HORIZON)
    if method == "naive":
        return np.full(HORIZON, train[-1])
    if method == "seasonal_naive":
        return train[-PERIOD:][h % PERIOD]
    if method == "seasonal_mean":
        weeks = train[-4 * PERIOD :].reshape(4, PERIOD).mean(axis=0)
        return weeks[h % PERIOD]
    raise ValueError(method)


def metrics(actual: np.ndarray, pred: np.ndarray, train: np.ndarray) -> dict[str, float]:
    scale = np.mean(np.abs(train[PERIOD:] - train[:-PERIOD]))
    err = np.abs(actual - pred)
    denom = np.abs(actual) + np.abs(pred)
    smape = np.mean(np.where(denom > 0, 2 * err / np.where(denom > 0, denom, 1), 0.0)) * 100
    return {
        "mase": float(np.mean(err) / scale) if scale else float("nan"),
        "wape": float(err.sum() / np.abs(actual).sum() * 100),
        "smape": float(smape),
    }


def evaluate(name: str, series: pd.Series, count: int, step: int):
    rows = []
    for o in origins(series, count, step):
        train = series.iloc[:o].to_numpy()
        actual = series.iloc[o : o + HORIZON].to_numpy()
        fit = forecast(series.iloc[:o], horizon=HORIZON, method="auto", period=PERIOD)
        preds = {"helix": fit.mean}
        preds.update({m: baseline(train, m) for m in ("naive", "seasonal_naive", "seasonal_mean")})
        for method, pred in preds.items():
            row = {"series": name, "origin": str(series.index[o].date()), "method": method}
            row.update(metrics(actual, pred, train))
            if method == "helix":
                row["piCoverage"] = float(np.mean((actual >= fit.lower) & (actual <= fit.upper)))
                row["model"] = fit.method_used
            rows.append(row)
    return rows


def main() -> None:
    started = time.time()
    series = load_series()
    plan = {
        "retail_revenue": (20, 14),
        "retail_orders": (20, 14),
        "nyc_taxi": (10, 7),
        "helix_orders": (4, 7),
    }
    rows = []
    for name, (count, step) in plan.items():
        print(
            f"{name}: {len(series[name])} days, {series[name].index[0].date()} to "
            f"{series[name].index[-1].date()}"
        )
        rows += evaluate(name, series[name], count, step)
    table = pd.DataFrame(rows)
    summary = (
        table.groupby(["series", "method"])[["mase", "wape", "smape"]].mean().round(3).reset_index()
    )
    wins = {}
    for name in plan:
        t = table[table.series == name].pivot(index="origin", columns="method", values="mase")
        wins[name] = {
            "originsWhereHelixBeatsSeasonalNaive": int((t.helix < t.seasonal_naive).sum()),
            "origins": int(len(t)),
        }
    helix = table[table.method == "helix"]
    coverage = helix.groupby("series")["piCoverage"].mean().round(3).to_dict()
    models = helix.groupby("series")["model"].value_counts().unstack(fill_value=0).to_dict("index")
    print(summary.to_string(index=False))
    print("helix wins vs seasonal naive:", wins)
    print("95% PI coverage:", coverage)
    write_json(
        "forecast.json",
        {
            "horizonDays": HORIZON,
            "series": {
                k: {"days": len(v), "start": str(v.index[0].date()), "end": str(v.index[-1].date())}
                for k, v in series.items()
            },
            "summary": summary.to_dict("records"),
            "wins": wins,
            "piCoverage95": coverage,
            "modelsChosen": models,
            "rows": rows,
            "seconds": round(time.time() - started, 1),
        },
    )


if __name__ == "__main__":
    main()

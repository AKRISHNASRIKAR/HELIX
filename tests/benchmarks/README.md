# Benchmarks

Measures each part of HELIX on public data, against simple baselines, with
standard metrics. Results: [docs/research/benchmark-results.md](../../docs/research/benchmark-results.md).

`tests/evaluation` checks that the product gets the demo scenario right end
to end. This folder answers the broader question: how accurate is each part
on data we did not design?

## What HELIX's "model" is

HELIX has no trained neural network. Accuracy is measured per part:

| Part | How it works | Measured on |
|---|---|---|
| Anomaly detection | STL seasonal decomposition, then a robust (median/MAD) z-score of the residual | NAB, NAB daily subset, 300 controlled series |
| Forecasting | ETS and ARIMA (statsmodels), picked per series by an internal backtest | UCI Online Retail II, NYC taxi (NAB) |
| Root cause | Five agents: detect the anomaly, split it by dimension, line it up with deploys, rank candidates | 47 incidents + 10 controls, synthetic and real (UCI) |

## Datasets

| Dataset | Real or synthetic | Size | Source and licence | Used for |
|---|---|---|---|---|
| Numenta Anomaly Benchmark (NAB) | Real (plus 11 artificial series NAB ships) | 58 series, 365,558 points, 116 labelled windows | [github.com/numenta/NAB](https://github.com/numenta/NAB), AGPL-3.0. Labels by NAB's authors. | Anomaly detection |
| UCI Online Retail II | Real | 1,067,371 transactions of a UK online retailer, 2009-12-01 to 2011-12-09 | [doi.org/10.24432/C5CG6D](https://doi.org/10.24432/C5CG6D), CC BY 4.0 | Forecasting; root cause with planted incidents |
| NYC taxi demand (part of NAB) | Real | 10,320 half-hour counts, Jul 2014 to Jan 2015, 5 labelled events (marathon, Thanksgiving, Christmas, New Year, blizzard) | NAB, as above | Forecasting; anomaly detection (daily subset) |
| Controlled daily series | Synthetic, generated here | 300 series x 120 days, 406 injected anomalies | `bench_anomaly.py`, seed 20261217 | Detection rate by anomaly size |
| Root-cause scenarios | 50 synthetic + 7 built on real UCI invoices | 57 per set, four sets (dev, test, holdout, final) | `rca_scenarios.py`, seeds 20261217 to 20261220 | Root cause |
| HELIX demo fixture | Synthetic | 23,916 orders, 40 deploys | `tests/fixtures` | Reference only |

The demo fixture is never used to claim accuracy: we designed it, so it
only shows the pipeline works.

## Method choices that matter

- **Baselines.** Every number is next to what a simple method gets on the
  same data: global z-score, IQR, rolling z-score for detection; naive,
  seasonal naive, 4-week seasonal mean for forecasting.
- **No peeking.** Forecasts use rolling origin: only data before each origin
  is visible. Root-cause scenarios come in four sets with the same generator
  and different seeds. `dev`, `test` and `holdout` were inspected while
  finding and fixing failures; `final` was generated after every fix, run
  once, and is the only set reported. Each set is run twice: the open
  question ("Why did revenue drop?") and with the incident day named
  (`--dated`, "... on October 8?"; controls name an ordinary weekday). Results before the fixes are kept in
  `results/rca-*.before-fixes.json` for the before/after table.
- **Operating point.** Detection is reported at |score| >= 4 because that is
  where monitors open investigations (minSeverity HIGH), plus the best
  threshold for every method so no method is judged at a bad setting.
- **Incident size is measured, not assumed.** Each scenario records its
  realised effect (revenue that day against the same day without the
  incident), and accuracy is broken down by it.
- **Controls.** 10 root-cause scenarios have nothing planted, to measure
  false blame.
- **No LLM.** Root cause runs with `HELIX_LLM=off` (the rules planner and
  writer), the same configuration as `tests/evaluation`. No paid API calls.
- **Uncertainty.** Proportions carry a Wilson 95% interval.

## Limits (say these before someone else does)

- NAB's official score rewards early, online detection. Here detection is
  offline (the whole series is visible), so the numbers are window-level F1
  and are not comparable to the NAB leaderboard.
- Root-cause incidents are planted, even in the real UCI data. Real data
  supplies realistic noise, gaps and odd days, but the incident itself is
  injected. There is no public dataset of business incidents with labelled
  causes.
- Only 7 UCI windows qualify (90 days with no store-closure weekday), so the
  real-data root-cause numbers have wide intervals.
- Root-cause checks are text matches on the root-cause statement (day,
  dimension value, deploy service and version), not human judgement.

## Running it

```bash
cd tests/benchmarks
python3.12 -m venv .venv
.venv/bin/pip install pandas==2.2.3 numpy==2.2.1 scipy==1.14.1 statsmodels==0.14.4 openpyxl \
  -e ../../analytics/anomaly-detection -e ../../analytics/forecasting
.venv/bin/python fetch_datasets.py      # ~95 MB, checksums printed
.venv/bin/python bench_anomaly.py       # ~2 min
.venv/bin/python bench_forecast.py      # ~5 min
for s in dev test holdout final; do .venv/bin/python rca_scenarios.py --set $s; done
```

Root cause needs the local stack (see the main README, option C) with the
LLM off and mcp-demo serving a file the runner can overwrite:

```bash
HELIX_LLM=off ANTHROPIC_API_KEY= <start agent-runtime>
MCP_DEMO_FIXTURE_PATH=/some/scratch/deployments.json <start mcp-demo>
python3 run_rca.py --set final --deploy-file /some/scratch/deployments.json
python3 run_rca.py --set final --dated --deploy-file /some/scratch/deployments.json
.venv/bin/python report.py   # docs/research/benchmark-results.md + apps/web/lib/benchmark-results.json
```

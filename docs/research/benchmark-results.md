# HELIX benchmark results

Generated 2026-12-17 by `tests/benchmarks/report.py` from `tests/benchmarks/results/*.json`. Method, datasets and how to reproduce: [tests/benchmarks/README.md](../../tests/benchmarks/README.md).

## Summary

| Part | Dataset | Result | Against the standard baseline | Against the best simple baseline |
|---|---|---|---|---|
| Anomaly detection | 300 controlled daily series | F1 0.63 | | better (0.43) |
| Anomaly detection | NAB, daily (real) | best F1 0.61 | | worse (0.69) |
| Anomaly detection | NAB, hourly (real) | best F1 0.39 | | worse (0.51) |
| Forecasting | UCI retail revenue (real) | MASE 0.85 | seasonal naive: better (0.95) | worse (0.81) |
| Forecasting | UCI retail orders (real) | MASE 0.87 | seasonal naive: better (0.90) | worse (0.84) |
| Forecasting | NYC taxi (real) | MASE 2.03 | seasonal naive: better (2.24) | worse (1.79) |
| Root cause, question names the day | 40 synthetic incidents | 39/40 fully correct | | no baseline yet |
| Root cause, question names the day | 5 incidents in real UCI data | 4/5 fully correct | | no baseline yet |
| Root cause, question names the day | 10 controls (nothing planted) | 9/10 with no cause named | | |
| Root cause, open question | 40 synthetic incidents | 29/40 fully correct | | no baseline yet |
| Root cause, open question | 5 incidents in real UCI data | 1/5 fully correct | | no baseline yet |
| Root cause, open question | 10 controls (nothing planted) | 7/10 with no cause named | | |

Reported set (`final`, seed 20261220): generated after every fix and run once. The `dev`, `test` and `holdout` sets were all inspected while finding and fixing failures, so their scores are not reported as accuracy.

## Standard metrics

Each test case has a known answer, so outcomes are counted like a classifier: TP (found), FP (false alarm), FN (missed), TN (correctly quiet). Precision = TP/(TP+FP), recall = TP/(TP+FN), F1 = 2PR/(P+R), accuracy = (TP+TN)/all, specificity = TN/(TN+FP). Forecast accuracy = 100% minus WAPE (total absolute error / total actual).

**Finding the root cause** (55 test cases (45 with a planted problem, 10 with nothing planted))
TP 43, FP 1, FN 2, TN 9: precision 97.7%, recall 95.6%, F1 0.97, accuracy 94.5%, specificity 90.0%

**Blaming a software release** (55 test cases (33 where a release caused it))
TP 33, FP 0, FN 0, TN 22: precision 100.0%, recall 100.0%, F1 1.00, accuracy 100.0%, specificity 100.0%

**Spotting unusual days** (300 series, 406 planted anomalies, 36,000 days)
TP 261, FP 163, FN 145, TN 35431: precision 61.6%, recall 64.3%, F1 0.63, accuracy 99.1%, specificity 99.5%

**Forecasting** (rolling 14-day forecasts on 3 real series)
- NYC taxi: HELIX 88%, same as last week 87%, 95% range contained the actual 79%
- UCI retail orders: HELIX 75%, same as last week 74%, 95% range contained the actual 97%
- UCI retail revenue: HELIX 64%, same as last week 59%, 95% range contained the actual 98%

## 1. Anomaly detection

**NAB, hourly.** 58 series, 116 labelled anomaly windows, 54,827 hourly points. Window recall = labelled windows with at least one alert inside; event precision = alerts (consecutive flagged hours merged) that fall inside a window.

| Method | F1 at monitor threshold (4) | Recall | Precision | Best F1 (threshold) |
|---|---|---|---|---|
| HELIX (STL + robust z) | 0.29 | 0.87 | 0.18 | 0.39 (8) |
| Global robust z-score | 0.30 | 0.79 | 0.18 | 0.35 (8) |
| IQR (Tukey fences) | 0.32 | 0.76 | 0.20 | 0.38 (8) |
| Rolling z-score (7 periods) | 0.49 | 0.66 | 0.39 | 0.51 (5) |

**NAB, daily subset.** The 11 NAB series spanning 8+ weeks, resampled to daily means (period 7), the way HELIX monitors run. 29 labelled windows, 1,171 days.

| Method | F1 at monitor threshold (4) | Recall | Precision | Best F1 (threshold) |
|---|---|---|---|---|
| HELIX (STL + robust z) | 0.61 | 0.55 (16/29) | 0.68 | 0.61 (4) |
| Global robust z-score | 0.51 | 0.38 (11/29) | 0.79 | 0.62 (3) |
| IQR (Tukey fences) | 0.56 | 0.41 (12/29) | 0.86 | 0.69 (3) |
| Rolling z-score (7 periods) | 0.46 | 0.31 (9/29) | 0.91 | 0.63 (3) |

**Controlled daily series.** 300 generated daily business series, 406 injected spikes and drops of known size (in multiples of the series' noise), 36,000 days, scored day by day.

| Method | F1 at threshold 4 | Precision | Recall | Recall at 3 / 4 / 6 / 8 sigma | False alerts per 100 days |
|---|---|---|---|---|---|
| HELIX (STL + robust z) | 0.63 | 0.62 | 0.64 | 27% / 56% / 84% / 97% | 0.45 |
| Global robust z-score | 0.31 | 0.58 | 0.21 | 0% / 11% / 28% / 50% | 0.17 |
| IQR (Tukey fences) | 0.43 | 0.89 | 0.28 | 4% / 18% / 44% / 52% | 0.04 |
| Rolling z-score (7 periods) | 0.40 | 0.89 | 0.26 | 3% / 16% / 42% / 48% | 0.04 |

At the engine's own flag threshold (3) HELIX's precision on the controlled series falls to 0.36, and 75% of series with nothing injected get at least one alert over 120 days. Monitors only open investigations at HIGH (|score| >= 4), which is the operating point used above.

## 2. Forecasting

Rolling origin, 14-day horizon, refit at every origin with only past data visible. MASE below 1 means better than a seasonal-naive forecast on the training data; lower is better for every metric.

| Series | Days | HELIX MASE | Seasonal naive | Seasonal mean (4 wk) | Naive | HELIX WAPE | Best WAPE | HELIX beats seasonal naive | HELIX 95% interval coverage |
|---|---|---|---|---|---|---|---|---|---|
| UCI retail, revenue | 739 | 0.85 | 0.95 | 0.81 | 1.44 | 36.5% | 34.9% | 17/20 origins | 98% |
| UCI retail, orders | 739 | 0.87 | 0.90 | 0.84 | 1.63 | 25.0% | 23.6% | 11/20 origins | 97% |
| NYC taxi passengers (NAB) | 213 | 2.03 | 2.24 | 1.79 | 3.23 | 11.9% | 10.6% | 7/10 origins | 79% |
| HELIX demo fixture (synthetic) | 90 | 1.04 | 1.02 | 1.24 | 2.10 | 8.0% | 7.9% | 1/3 origins | 90% |

## 3. Root cause (reported set, question names the day)

55 scenarios: 40 synthetic incidents, 5 incidents planted in real UCI retail data, 10 controls with nothing planted. Each ran as a fresh organization through the full stack (upload, agents, synthesis), rules mode, no LLM.

| Measure | Result |
|---|---|
| Fully correct (every applicable check) | **43/45 (96%)**, 95% CI 85% to 99% |
| Right day | **43/45 (96%)**, 95% CI 85% to 99% |
| Right channel / segment / country | **37/39 (95%)**, 95% CI 83% to 99% |
| Right deploy named (scenarios where a deploy caused it) | **33/33 (100%)**, 95% CI 90% to 100% |
| No deploy blamed when none caused it | **7/7 (100%)**, 95% CI 65% to 100% |
| Synthetic, fully correct | **39/40 (98%)**, 95% CI 87% to 100% |
| Real data (UCI), fully correct | **4/5 (80%)**, 95% CI 38% to 96% |
| Controls: blamed a deploy anyway | **0/10 (0%)**, 95% CI 0% to 28% |
| Controls: still reported a root cause | **1/10 (10%)**, 95% CI 2% to 40% |
| Stated numbers not traceable to evidence | 2 of 1870 |
| Latency, median / max | 1.2s / 2.0s |

By incident type:

| Type | Fully correct | Right day | Right dimension | Deploy check |
|---|---|---|---|---|
| channel_drop | 14/14 | 14/14 | 14/14 | 14/14 |
| channel_spike | 5/6 | 5/6 | 5/6 | 6/6 |
| country_drop | 4/5 | 4/5 | 4/5 | n/a |
| orders_drop | 6/6 | 6/6 | 6/6 | 6/6 |
| refund_spike | 6/6 | 6/6 | n/a | 6/6 |
| segment_drop | 8/8 | 8/8 | 8/8 | 8/8 |

By realised size of the incident (revenue on the day against the same day without it):

| Realised size | Fully correct | Right day |
|---|---|---|
| under 15% | 3/3 | 3/3 |
| 15% to 30% | 14/15 | 14/15 |
| 30% or more | 20/21 | 20/21 |

<details><summary>Every miss, with what HELIX said</summary>

| Scenario | Type | Truth | Failed checks | HELIX's root cause |
|---|---|---|---|---|
| syn-32 | channel_spike | 2026-10-07 partner no deploy | date, dimension |  |
| uci-04 | country_drop | 2011-08-04 United Kingdom no deploy | date, dimension |  |

</details>

## 3. Root cause (reported set, open question)

55 scenarios: 40 synthetic incidents, 5 incidents planted in real UCI retail data, 10 controls with nothing planted. Each ran as a fresh organization through the full stack (upload, agents, synthesis), rules mode, no LLM.

| Measure | Result |
|---|---|
| Fully correct (every applicable check) | **30/45 (67%)**, 95% CI 52% to 79% |
| Right day | **30/45 (67%)**, 95% CI 52% to 79% |
| Right channel / segment / country | **25/39 (64%)**, 95% CI 48% to 77% |
| Right deploy named (scenarios where a deploy caused it) | **25/33 (76%)**, 95% CI 59% to 87% |
| No deploy blamed when none caused it | **6/7 (86%)**, 95% CI 49% to 97% |
| Synthetic, fully correct | **29/40 (72%)**, 95% CI 57% to 84% |
| Real data (UCI), fully correct | **1/5 (20%)**, 95% CI 4% to 62% |
| Controls: blamed a deploy anyway | **0/10 (0%)**, 95% CI 0% to 28% |
| Controls: still reported a root cause | **3/10 (30%)**, 95% CI 11% to 60% |
| Stated numbers not traceable to evidence | 7 of 1893 |
| Latency, median / max | 1.2s / 1.8s |

By incident type:

| Type | Fully correct | Right day | Right dimension | Deploy check |
|---|---|---|---|---|
| channel_drop | 8/14 | 8/14 | 8/14 | 9/14 |
| channel_spike | 5/6 | 5/6 | 5/6 | 6/6 |
| country_drop | 1/5 | 1/5 | 2/5 | n/a |
| orders_drop | 4/6 | 4/6 | 4/6 | 4/6 |
| refund_spike | 6/6 | 6/6 | n/a | 6/6 |
| segment_drop | 6/8 | 6/8 | 6/8 | 6/8 |

By realised size of the incident (revenue on the day against the same day without it):

| Realised size | Fully correct | Right day |
|---|---|---|
| under 15% | 0/3 | 0/3 |
| 15% to 30% | 8/15 | 8/15 |
| 30% or more | 16/21 | 16/21 |

<details><summary>Every miss, with what HELIX said</summary>

| Scenario | Type | Truth | Failed checks | HELIX's root cause |
|---|---|---|---|---|
| syn-01 | channel_drop | 2026-07-08 web web-checkout | date, dimension, deploy |  |
| syn-03 | channel_drop | 2026-06-30 web no deploy | date, dimension |  |
| syn-04 | channel_drop | 2026-08-04 mobile mobile-api | date, dimension, deploy |  |
| syn-07 | channel_drop | 2026-09-07 web web-checkout | date, dimension, deploy |  |
| syn-12 | channel_drop | 2026-06-30 web no deploy | date, dimension, deploy | Revenue dropped 14.3% on Thursday 2026-06-25, concentrated in segment = enterprise (segment = enterprise explains 80.9% of the $3,716.05 shortfall), starting shortly after the enterprise-billing v4.19.6 deploy at 11:30 U |
| syn-14 | channel_drop | 2026-03-12 partner partner-gateway | date, dimension, deploy |  |
| syn-16 | orders_drop | 2026-08-11 partner partner-gateway | date, dimension, deploy |  |
| syn-17 | orders_drop | 2026-11-13 mobile mobile-api | date, dimension, deploy |  |
| syn-23 | segment_drop | 2026-10-01 enterprise enterprise-billing | date, dimension, deploy |  |
| syn-27 | segment_drop | 2026-04-30 enterprise enterprise-billing | date, dimension, deploy |  |
| syn-32 | channel_spike | 2026-10-07 partner no deploy | date, dimension |  |
| uci-02 | country_drop | 2010-11-25 United Kingdom no deploy | date, dimension |  |
| uci-03 | country_drop | 2011-03-16 United Kingdom no deploy | date | Revenue dropped on Thursday 2011-04-07 ($18,796.78 against an expected $39,441.88), concentrated in country = United Kingdom (country = United Kingdom alone accounts for more than the full shortfall of 10.75 orders, whil |
| uci-04 | country_drop | 2011-08-04 United Kingdom no deploy | date, dimension |  |
| uci-05 | country_drop | 2011-11-25 United Kingdom no deploy | date, dimension |  |

</details>

## 4. Failure patterns

| Pattern | Count | Example |
|---|---|---|
| Asked why something dropped, explained a spike instead | 0 of 33 |  |
| Asked about revenue, explained a different metric | 0 of 32 |  |
| Blamed a deploy when none caused it (controls included) | 0 of 17 |  |
| Named a root cause with nothing planted | 1 of 10 | syn-42 |
| Stated a shortfall that is under 5% of the real gap | 0 of 44 |  |
| Ignores the date in the question; explains the most extreme anomaly | how it works today | most real-data misses |

## 5. Before and after the fixes

Round 1 (dev, test): the same scenarios before and after fixing the failure patterns (question metric and direction, HIGH-severity bar, deploys named only when related, order counts no longer printed as dollars). Round 2 (holdout): the same scenarios asked openly, then with the incident day named, after adding date questions and the sharp-slice check.

| Set | Fully correct before | After | Controls naming a cause, before / after |
|---|---|---|---|
| dev | 25/47 | 31/47 | 9/10 / 0/10 |
| test | 27/47 | 28/47 | 10/10 / 1/10 |
| holdout | 28/47 | 41/47 | 1/10 / 0/10 |


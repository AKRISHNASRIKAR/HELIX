# Changelog

## Unreleased

### Added
- Evaluation page in the web app: datasets, accuracy against baselines and
  root-cause results, generated from the benchmark results.
- Forecasting: `auto` also considers a seasonal mean (same weekday, last 4
  weeks) and an equal-weight combination of ETS and the seasonal mean, and
  picks by mean error over the last three 14-day windows instead of one.
- Questions can name a day ("Why did revenue drop on October 8?"). HELIX then
  explains that day only; if the total is within its normal range it still
  checks whether one channel, segment or country fell sharply (30% or more).
- `tests/benchmarks`: accuracy benchmarks on public data with baselines.
  Anomaly detection on the Numenta Anomaly Benchmark plus 300 controlled
  daily series; forecasting on UCI Online Retail II and NYC taxi demand with
  rolling-origin evaluation; root cause on 57 generated scenarios (50
  synthetic, 7 planted in real UCI data), with a held-out set and
  controls. Results in `docs/research/benchmark-results.md`.

- Evaluation page and benchmark report: standard metrics (TP, FP, FN, TN,
  precision, recall, F1, accuracy, specificity, forecast accuracy) with how
  each is counted, on a shorter Evaluation page. Data sources page lists the
  public datasets used.

### Changed
- Simpler web app: sidebar down to Overview, Data sources, Investigations,
  Evaluation and How it works (Settings in the account menu); an investigation
  has two tabs, the answer first and "How the agents got there" (plan, replay,
  evidence graph, trace) second; the overview leads with a four-step "what to
  do next" path and folds extra charts into "More charts". Old links still work.

### Fixed
- Root cause answers the question that was asked: only anomalies on the
  question's metric and in its direction count (no more explaining a spike
  when asked about a drop, or refunds when asked about revenue).
- Root cause needs a HIGH or CRITICAL anomaly; otherwise the summary says no
  significant change was found instead of naming a natural wobble.
- A deploy is named as the trigger only when it relates to what broke
  (shares a word with the affected segment or metric area), not just because
  it shipped nearby.
- Order-count breakdowns are no longer printed in dollars ("$45.50 shortfall"
  for 45.5 orders).
- No-root-cause summaries no longer state an averaged "overall confidence".

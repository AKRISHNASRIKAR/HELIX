# Decisions

Architecture decisions live in `docs/decisions/` (ADRs). This file logs
smaller calls, newest first.

## 2026-12-17: Dated questions and a final untouched set

- **A named day overrides the severity bar.** The user already pointed at the
  day, so it is explained at any score, but a cause is named only when one
  slice moved 30% or more the asked way (keeps controls quiet).
- **Forecast selection over three windows** and a combined ETS + seasonal
  mean candidate (forecast combination, as in the M4 competition results).
  Tried and dropped: a hybrid STL + trailing-window detector (no gain on any
  detection set).
- **Reported root-cause set is `final`** (seed 20261220), generated after
  every fix and run once. dev, test and holdout were all inspected.

## 2026-12-17: Root cause only answers significant, matching anomalies

- **Severity bar HIGH** (|score| >= 4), the same bar monitors alert at.
  Smaller incidents now get "no significant change" instead of a guess;
  this trades some recall on subtle incidents for no false causes.
- **Deploys need a link to what broke** (the Product Agent's keyword match).
  Right-deploy recall drops (triggers with unrelated names are missed), false
  blame goes to near zero.
- **Held-out set regenerated after the fixes** (`holdout`, seed 20261219):
  dev and test were both inspected while fixing, so only holdout is reported.

## 2026-12-17: How accuracy is measured

- **Accuracy is reported per part** (detection, forecasting, root cause), not
  as one "model accuracy": HELIX has no single trained model.
- **Public datasets:** Numenta Anomaly Benchmark (detection) and UCI Online
  Retail II (forecasting, and root cause with planted incidents). Yahoo S5
  was skipped because it needs an access request.
- **Every metric has a baseline** run on the same data (z-score, IQR,
  rolling z-score; naive, seasonal naive, seasonal mean).
- **Root cause uses a held-out test set:** the `dev` seed was used while
  building; only the `test` seed is reported.
- **Detection is reported at |score| >= 4**, the threshold monitors alert at,
  plus each method's best threshold.
- **Root-cause benchmark runs with the LLM off.** No paid API calls; a
  "give Claude the CSV" baseline is not run yet.

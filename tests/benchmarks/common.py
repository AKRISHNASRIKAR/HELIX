"""Shared helpers for the public-dataset benchmarks."""

from __future__ import annotations

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"
RESULTS = HERE / "results"
NAB_DIR = DATA / "nab"
RETAIL_XLSX = DATA / "retail" / "online_retail_II.xlsx"


def require(path: Path) -> Path:
    if not path.exists():
        raise SystemExit(f"missing {path}: run `python fetch_datasets.py` first")
    return path


def write_json(name: str, payload) -> Path:
    RESULTS.mkdir(exist_ok=True)
    out = RESULTS / name
    out.write_text(json.dumps(payload, indent=2, default=float) + "\n")
    return out


def prf(tp: int, fp: int, fn: int) -> dict[str, float]:
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
    return {"precision": precision, "recall": recall, "f1": f1, "tp": tp, "fp": fp, "fn": fn}

# ruff: noqa: E501  (long lines are report and table text)
"""Download the public benchmark datasets into tests/benchmarks/data (gitignored).

- Numenta Anomaly Benchmark (NAB): 58 labelled time series, real and
  artificial. https://github.com/numenta/NAB (data under AGPL-3.0, labels in
  labels/combined_windows.json).
- UCI Online Retail II: every transaction of a UK online retailer,
  2009-12-01 to 2011-12-09 (1,067,371 rows). https://doi.org/10.24432/C5CG6D
  (CC BY 4.0).

Checksums are the archives this benchmark was run on; a mismatch is reported,
not fatal, so a re-published archive can still be used (and noted).
"""

from __future__ import annotations

import hashlib
import shutil
import urllib.request
import zipfile

from common import DATA

SOURCES = {
    "nab.zip": (
        "https://github.com/numenta/NAB/archive/refs/heads/master.zip",
        "560c86161cdbd487a52f8e1050f7c4129744d862bcbd9d985a4fe8cf8f788bd5",
    ),
    "online_retail_ii.zip": (
        "https://archive.ics.uci.edu/static/public/502/online+retail+ii.zip",
        "572e36277c2390fbfde10664750731e0a86f55e33470d91919085f0408e67bfb",
    ),
}


def sha256(path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main() -> None:
    DATA.mkdir(exist_ok=True)
    for name, (url, expected) in SOURCES.items():
        target = DATA / name
        if not target.exists():
            print(f"downloading {url}")
            with urllib.request.urlopen(url) as resp, open(target, "wb") as out:
                shutil.copyfileobj(resp, out)
        actual = sha256(target)
        print(
            f"{name}: sha256 {actual} {'(matches)' if actual == expected else '(DIFFERS from the benchmarked archive)'}"
        )

    nab = DATA / "nab"
    if not nab.exists():
        with zipfile.ZipFile(DATA / "nab.zip") as zf:
            members = [
                m
                for m in zf.namelist()
                if m.startswith("NAB-master/data/")
                or m in ("NAB-master/labels/combined_windows.json", "NAB-master/LICENSE.txt")
            ]
            zf.extractall(DATA, members)
        (DATA / "NAB-master").rename(nab)
    retail = DATA / "retail"
    if not retail.exists():
        with zipfile.ZipFile(DATA / "online_retail_ii.zip") as zf:
            zf.extractall(retail)
    print("datasets ready in", DATA)


if __name__ == "__main__":
    main()

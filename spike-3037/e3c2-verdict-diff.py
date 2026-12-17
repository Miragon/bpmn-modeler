"""E3c2: diff the route oracle's per-case results between two heads.

Usage: python3 -I verdict-diff.py <labelA> <labelB>   (reads oracle-<label>-{main,seed-1,seed-42,seed-9001}.log)
Compared per case: the merge's kind, both gates' verdicts, the outcome against the oracle, the plan,
the merged and derived routes, today's verdict and the oracle route; for the pairs models also a hash of
the merged text (fuzz element ids are random per run, so its texts differ in ids alone).
"""
import json, sys
from collections import Counter
import os
S = os.environ.get("E3C2_LOGS", ".")
SETS = ["main", "seed-1", "seed-42", "seed-9001"]
FIELDS = ["mergeKind", "verdict", "coreVerdict", "outcome", "plan", "merged", "derived", "today", "oracle", "theirs", "ours"]

def rows(label, s):
    out = {}
    for line in open(f"{S}/oracle-{label}-{s}.log"):
        at = line.find("ROUTE_ORACLE_RESULT ")
        if at >= 0:
            r = json.loads(line[at + 20:])
            out[(s, r["name"])] = r
    return out

a, b = sys.argv[1], sys.argv[2]
total = Counter(); diffs = []
for s in SETS:
    ra, rb = rows(a, s), rows(b, s)
    assert ra.keys() == rb.keys(), s
    for key in ra:
        x, y = ra[key], rb[key]
        fields = FIELDS + (["mergedHash"] if x["model"] != "fuzz" else [])
        changed = [f for f in fields if x.get(f) != y.get(f)]
        total[(s, x["model"])] += 1
        if changed:
            diffs.append((key, changed, {f: (x.get(f), y.get(f)) for f in changed}, x["cls"]))
print(f"cases compared: {sum(total.values())} " + str(dict(total)))
print(f"cases that differ {a} -> {b}: {len(diffs)}")
by = Counter((k[0], d["verdict"] if "verdict" in d else None, cls) for k, ch, d, cls in diffs)
for k, n in sorted(by.items(), key=str): print("  ", k, n)
for key, changed, d, cls in diffs[: int(sys.argv[3]) if len(sys.argv) > 3 else 15]:
    print("  ", key, cls, d)

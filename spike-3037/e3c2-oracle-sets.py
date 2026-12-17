"""E3c2: per set, the oracle outcomes of two heads and the refusals the bend rule adds.

Usage: python3 -I oracle-sets.py <old label> <new label>
A refusal is added where the old head was not refused (identical, or alreadyMerged counted identical)
and the new one is. `dropped-to-move-side` is the verifier's reading (derived route == the move side's).
"""
import json, sys
from collections import Counter, defaultdict
import os
S = os.environ.get("E3C2_LOGS", ".")

def rows(label, s):
    for line in open(f"{S}/oracle-{label}-{s}.log"):
        at = line.find("ROUTE_ORACLE_RESULT ")
        if at >= 0:
            yield json.loads(line[at + 20:])

def outcome(r):
    # alreadyMerged: nothing written, the page imports the peer's text; identical when that route is the oracle's
    if r["verdict"] == "alreadyMerged":
        return "identical" if r["theirs"] == r["oracle"] or _within(r["theirs"], r["oracle"]) else "alreadyMerged-differs"
    return r["outcome"]

def _pts(t): return [tuple(map(float, p.split(","))) for p in t.split()] if t not in ("-", None) else None
def _within(a, b):
    a, b = _pts(a), _pts(b)
    return a is not None and b is not None and len(a) == len(b) and all(abs(p[0]-q[0]) <= 1 and abs(p[1]-q[1]) <= 1 for p, q in zip(a, b))

old_l, new_l = sys.argv[1], sys.argv[2]
for s in ["main", "seed-1", "seed-42", "seed-9001"]:
    old = {r["name"]: r for r in rows(old_l, s)}
    new = {r["name"]: r for r in rows(new_l, s)}
    sets = defaultdict(list)
    for name, r in new.items():
        sets[r["model"] if s == "main" else f"fuzz {s}"].append(name)
    for setname, names in sets.items():
        o = Counter(outcome(old[n]) for n in names)
        nw = Counter(outcome(new[n]) for n in names)
        added = [n for n in names if outcome(old[n]) != "refused" and outcome(new[n]) == "refused"]
        kinds = Counter((new[n]["cls"], new[n]["verdict"], old[n]["verdict"]) for n in added)
        verifier = sum(1 for n in added if (old[n]["derived"] == (old[n]["ours"] if old[n]["cls"] == "move/waypoint" else old[n]["theirs"])))
        also = [n for n in names if outcome(old[n]) == "refused" and new[n]["plan"] != old[n]["plan"]]
        print(f"{setname:15s} cases {len(names):4d} | old {dict(o)} | new {dict(nw)} | refusals added {len(added)} "
              f"(verifier's reading {verifier}) {dict(kinds)} | already refused, plan now notDerivable {len(also)}")

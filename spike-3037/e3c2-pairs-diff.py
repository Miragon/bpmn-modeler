"""E3c2: diff the pairs rows of two heads.

Usage: python3 -I pairs-diff.py <old jsonl> <new jsonl>
Per row (model, strategy, local, peer): merged or refused, lost, clash, gate verdict, the page's host note,
and the outcome with `placed=` normalized (decision 1 changes only the placement label). Rows that differ are
listed with the route pair's flow where one exists.
"""
import json, re, sys
from collections import Counter

def rows(path):
    out = {}
    for line in open(path):
        at = line.find("PEER_PAIRS_RESULT ")
        if at < 0: continue
        r = json.loads(line[at + 18:])
        for row in r["rows"]:
            out.setdefault((r["model"], row["strategy"], row["local"], row["peer"]), row)
    return out

RANDOM_ID = re.compile(r"\b([A-Za-z]+)_[0-9a-z]{7}(?=\b|_di\b)")

def ids(value):
    """bpmn-js gives an appended shape and flow a random id; two runs differ in those alone."""
    if not isinstance(value, str):
        return value
    return ",".join(sorted(RANDOM_ID.sub(r"\1_ID", part) for part in value.split(",")))

def norm(outcome):
    o = re.sub(r" placed=\S+", "", outcome)
    o = re.sub(r" misplaced=\S+", "", o)
    return re.sub(r" derived=\S+", "", o)

def host(row):
    m = re.search(r"host=(\S+)", row.get("page", ""))
    return m.group(1) if m else None

old, new = rows(sys.argv[1]), rows(sys.argv[2])
assert old.keys() == new.keys(), (len(old), len(new))
diff = Counter(); listed = []
placement = Counter()
for key in old:
    a, b = old[key], new[key]
    fields = {"verdict": (a["outcome"].split()[0], b["outcome"].split()[0]), "lost": (a["lost"], b["lost"]),
              "clash": (a["clash"], b["clash"]), "gate": (a.get("gate"), b.get("gate")), "host": (host(a), host(b)),
              "outcome": (norm(a["outcome"]), norm(b["outcome"]))}
    changed = {k: v for k, v in fields.items() if ids(v[0]) != ids(v[1])}
    if changed:
        diff[(key[0], key[1])] += 1
        listed.append((key, changed))
    pa = re.search(r"placed=(\S+)", a["outcome"]); pb = re.search(r"placed=(\S+)", b["outcome"])
    if a["relation"] != "same" and (pa or pb):
        placement[(key[0], key[1], pa.group(1) if pa else "-", pb.group(1) if pb else "-")] += 1
print("rows compared", len(old), "rows that differ (beyond placement)", sum(diff.values()), dict(diff))
for key, changed in listed: print("  ", key, changed)
print("placement of different-element clean rows old -> new:")
for k, n in sorted(placement.items()):
    if k[2] != k[3]: print("  ", k, n)

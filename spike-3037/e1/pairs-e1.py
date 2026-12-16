"""Spike #3037 E1: the anchored strategies against ourHost, row by row, and why each gate reading refuses.

Usage: python3 -I pairs-e1.py <pairs jsonl>

- Row-by-row: each row of ourHostAnchored, ourHostAnchoredGate and ourHostAnchoredUngated against ourHost
  (resp. ourHostUngated): outcome class, lost, clash, placed; random ids of appended elements normalized.
- Gate reasons over the ungated rows that merged: `gateWhyMyers` / `gateWhyAnchored` (the emulator gate's verdict,
  `misplaced:<ids>` where elementsMisplacedByMerge refuses), for the Myers merge (ourHostUngated) and the anchored
  merge (ourHostAnchoredUngated). (a) = anchored merge + Myers reading, (b) = anchored merge + anchored reading.
"""
import json, re, sys
from collections import Counter

R = re.compile(r"(Flow|Activity|Event|Gateway)_[0-9a-z]{7}")
n = lambda s: R.sub(r"\1_*", s)
rows = {}
models = []
for line in open(sys.argv[1]):
    r = json.loads(line[line.find("{"):])
    models.append(r["model"])
    for x in r["rows"]:
        rows[(r["model"], x["strategy"], x["local"], x["peer"])] = x
key = lambda x: (x["outcome"].split()[0], n(x["lost"]), n(x["clash"]), "placed=false" in x["outcome"])
for model in models:
    print(f"== {model}")
    for strat, ref in (("ourHostAnchored", "ourHost"), ("ourHostAnchoredGate", "ourHost"),
                       ("ourHostAnchoredUngated", "ourHostUngated")):
        ks = [k for k in rows if k[0] == model and k[1] == strat]
        diff = [k for k in ks if key(rows[k]) != key(rows[(model, ref, k[2], k[3])])]
        print(f"   {strat} vs {ref}: {len(ks)} rows, {len(diff)} differ")
        for k in diff[:10]:
            print("      ", k[2], "x", k[3], key(rows[(model, ref, k[2], k[3])]), "->", key(rows[k]))
    for strat, label in (("ourHostUngated", "Myers merge"), ("ourHostAnchoredUngated", "anchored merge")):
        merged = [rows[k] for k in rows if k[0] == model and k[1] == strat and rows[k]["outcome"].startswith("clean")]
        for field in ("gateWhyMyers", "gateWhyAnchored"):
            c = Counter(x.get(field, "?").split(":")[0] for x in merged)
            print(f"   {label}, {field}: {len(merged)} merged rows, {dict(c)}")
        mis = [(x["local"], x["peer"], x["gateWhyMyers"], x["gateWhyAnchored"]) for x in merged
               if x.get("gateWhyMyers", "").startswith("misplaced") or x.get("gateWhyAnchored", "").startswith("misplaced")]
        for m in mis: print("      misplaced:", m)
        disagree = [(x["local"], x["peer"], x["gateWhyMyers"], x["gateWhyAnchored"]) for x in merged
                    if x.get("gateWhyMyers") != x.get("gateWhyAnchored")]
        print(f"      readings disagree on {len(disagree)} rows {disagree[:5]}")

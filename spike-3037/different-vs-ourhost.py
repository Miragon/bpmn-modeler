"""Spike #3037: every different-element row of a strategy against today (ourHost), by what changed.

Usage: command python3 different-vs-ourhost.py <jsonl> [strategy] [today's reference for refusals]

Frozen line (plan.md section 5 Q1): "0 misplaced, no change against ourHost". Both parts are compared:
- properties: improved: ourHost lost a property the strategy kept, nothing new lost; regressed: the strategy
  lost a property, or a clash names `local` or `neither`, that ourHost did not.
- misplaced: `placed=false` in the row's outcome. The harness checks placement only on rows that return a text,
  so ourHost's refusals (outcome `conflict`) are unchecked there. Today's placement on those rows is read from the
  reference strategy (default `pageLineMergeOnly`: the page under the core merge with the replay off, which the
  proof shows ends where ourHost does on every pair); "unchecked" when the reference has no row.
Rows of one model are joined across result lines (a model may be split over two logs).
"""
import json, re, sys
from collections import Counter, defaultdict

RANDOM_ID = re.compile(r"(Flow|Activity)_[0-9a-z]{7}")


def props(v):
    return set() if v == "-" else {RANDOM_ID.sub(r"\1_*", p) for p in v.split(",")}


def misplaced(row):
    return "placed=false" in row["outcome"]


name = sys.argv[2] if len(sys.argv) > 2 else "pageReplayBehindLineMerge"
reference = sys.argv[3] if len(sys.argv) > 3 else "pageLineMergeOnly"
by_model = defaultdict(dict)
order = []
for line in open(sys.argv[1]):
    at = line.find("PEER_PAIRS_RESULT ")
    if at < 0:
        continue
    r = json.loads(line[at + len("PEER_PAIRS_RESULT "):])
    if r["model"] not in by_model:
        order.append(r["model"])
    for x in r["rows"]:
        by_model[r["model"]].setdefault((x["strategy"], x["local"], x["peer"]), x)

for model in order:
    rows = by_model[model]
    c = Counter()
    ex = []
    mis = Counter()
    mis_rows = []
    for (strategy, local, peer), x in rows.items():
        if strategy != name or x["relation"] == "same":
            continue
        o = rows[("ourHost", local, peer)]
        lost_new = props(x["lost"]) - props(o["lost"])
        lost_gone = props(o["lost"]) - props(x["lost"])
        clash_new = props(x["clash"]) - props(o["clash"])
        peer_new = {p for p in lost_new if p.startswith("peer:")}
        mixed_new = {p for p in clash_new if p.endswith("=neither")}
        local_win_new = {p for p in clash_new if p.endswith("=local")}
        local_new = {p for p in lost_new if p.startswith("local:")}
        if not lost_new and not clash_new:
            c["improved" if lost_gone else "same"] += 1
        else:
            c["regressed"] += 1
            if peer_new: c["regressed: peer loses a value"] += 1
            if local_win_new: c["regressed: local wins a clash"] += 1
            if mixed_new: c["regressed: mixed value (neither)"] += 1
            if local_new: c["regressed: local loses a value"] += 1
            ex.append(f"{local} x {peer} ({x['relation']}): new {sorted(lost_new | clash_new)} | ourHost {o['outcome'].split()[0]} | {x.get('page', '')[:110]}")
        if o["outcome"].startswith("clean"):
            today = "misplaced" if misplaced(o) else "placed"
            source = "ourHost"
        else:
            ref = rows.get((reference, local, peer))
            today = ("misplaced" if misplaced(ref) else "placed") if ref else "unchecked"
            source = reference if ref else "none"
        mine = "misplaced" if misplaced(x) else "placed"
        mis[(mine, today)] += 1
        if mine == "misplaced" or today == "misplaced":
            mis_rows.append(f"{local} x {peer} ({x['relation']}): strategy {mine}, today {today} (from {source}, ourHost {o['outcome'].split()[0]})")
    print(f"== {model} {name} different-element properties: {dict(c)}")
    for e in ex:
        print("   ", e)
    print(f"== {model} {name} different-element misplaced (strategy, today): {dict(mis)}")
    print(f"   strategy misplaced {mis[('misplaced', 'placed')] + mis[('misplaced', 'misplaced')] + mis[('misplaced', 'unchecked')]}: "
          f"new (today placed) {mis[('misplaced', 'placed')]}, misplaced today too {mis[('misplaced', 'misplaced')]}, "
          f"today unchecked {mis[('misplaced', 'unchecked')]}; fixed (today misplaced, strategy placed) {mis[('placed', 'misplaced')]}")
    for e in mis_rows:
        print("   ", e)

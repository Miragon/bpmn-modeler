"""Spike #3037 E2: Way 4 "scoped" (way4Scoped) against E3c after the fix (ourHostDerivedRoute), pair by pair.

Usage: command python3 -I e2-pairs.py <pairs jsonl> [strategy] [reference]

Per model:
1. Different elements, every row against the reference: worse where the strategy lost a property the
   reference kept, holds a clash as `local` or `neither` the reference did not, is misplaced (placed=false)
   where the reference was placed or derived, or a Q3 check fails (warnings, not drawn, edgesTouch=false,
   labelsNear=false, churn) that held on the reference. Refused where the reference merged counts as worse
   only if a property is lost. A route clash of a flow the harness counts as derived (its merged route equals
   bpmn-js playing both edits, E3c decision 1) is not worse. Better: the reference lost something the
   strategy keeps.
2. The wider set: every same-element pair of two different kinds of edit (the composite's
   "every pair of two different properties"), kept = lost "-" and clash "-", for ourHost, the reference
   and the strategy.
3. Churn over clean rows: the harness's churn (lines of the merged text that neither side holds, outside the
   elements both changed), max and rows above 0.
"""

import json
import re
import sys
from collections import Counter, defaultdict

RANDOM_ID = re.compile(r"(Flow|Activity|Task|BPMNShape_Activity|BPMNEdge_Flow)_[0-9a-z]{7}")


def props(value):
    return set() if value == "-" else {RANDOM_ID.sub(r"\1_*", p) for p in value.split(",")}


def results(path):
    for line in open(path):
        at = line.find("PEER_PAIRS_RESULT ")
        if at >= 0:
            yield json.loads(line[at + len("PEER_PAIRS_RESULT "):])


def lost_of(row, strict):
    """The row's lost properties; unless strict, without a label equal to bpmn-js playing both edits."""
    lost = props(row["lost"])
    return lost if strict else lost - props(row.get("labelAsOracle", "-"))


def q3_faults(row):
    if not row["outcome"].startswith("clean"):
        return set()
    faults = set()
    if "wf=false" in row["outcome"]:
        faults.add("wf")
    if not row.get("drawn"):
        faults.add("notDrawn")
    if row.get("warnings", 0) > 0:
        faults.add("warnings")
    if "edgesTouch=false" in row["outcome"]:
        faults.add("edges")
    if row.get("labelsNear") is False:
        faults.add("labelsFar")
    if row.get("churn", 0) != 0:
        faults.add("churn")
    return faults


def placement(row):
    if not row["outcome"].startswith("clean"):
        return "refused"
    if "placed=derived" in row["outcome"]:
        return "derived"
    return "misplaced" if "placed=false" in row["outcome"] else "placed"


def main():
    path = sys.argv[1]
    name = sys.argv[2] if len(sys.argv) > 2 else "way4Scoped"
    reference = sys.argv[3] if len(sys.argv) > 3 else "ourHostDerivedRoute"
    by_model = defaultdict(dict)
    order = []
    for result in results(path):
        if result["model"] not in by_model:
            order.append(result["model"])
        for row in result["rows"]:
            by_model[result["model"]][(row["strategy"], row["local"], row["peer"])] = row
    for model in order:
        for strict in (True, False):
            compare(model, by_model[model], name, reference, strict)
        report_wider(by_model[model], name, reference)


def compare(model, rows, name, reference, strict):
    if True:
        tally = Counter()
        worse, better = [], []
        for (strategy, local, peer), row in rows.items():
            if strategy != name or row["relation"] == "same":
                continue
            ref = rows[(reference, local, peer)]
            tally["pairs"] += 1
            tally[f"strategy {placement(row)}"] += 1
            tally[f"reference {placement(ref)}"] += 1
            tally["strategy kept"] += not lost_of(row, strict) and row["clash"] == "-"
            tally["reference kept"] += not lost_of(ref, strict) and ref["clash"] == "-"
            lost_new = lost_of(row, strict) - lost_of(ref, strict)
            lost_gone = lost_of(ref, strict) - lost_of(row, strict)
            derived_ids = set(re.findall(r"derived=([\w,]+)", row["outcome"])[0].split(",")) if "derived=" in row["outcome"] else set()
            clash_new = {
                c for c in props(row["clash"]) - props(ref["clash"])
                if not c.endswith("=peer") and not (
                    ".di.waypoint[]=" in c and f"{c.split('.di.')[0]}_di" in derived_ids
                )
            }
            misplaced_new = placement(row) == "misplaced" and placement(ref) in ("placed", "derived")
            q3_new = q3_faults(row) - q3_faults(ref)
            reasons = []
            if lost_new:
                reasons.append(f"lost {sorted(lost_new)}")
            if clash_new:
                reasons.append(f"clash {sorted(clash_new)}")
            if misplaced_new:
                reasons.append("misplaced")
            if q3_new:
                reasons.append(f"Q3 {sorted(q3_new)}")
            if placement(row) != placement(ref):
                tally[f"placement {placement(ref)} -> {placement(row)}"] += 1
            if reasons:
                worse.append(f"{local} x {peer} ({row['relation']}): {'; '.join(reasons)} | ref {ref['outcome'][:40]} | {row['outcome'][:40]}")
            elif lost_gone:
                better.append(f"{local} x {peer}: keeps {sorted(lost_gone)}")
        mode = "strict" if strict else "label as bpmn-js plays both not lost"
        print(f"== {model} different elements ({mode}), {name} against {reference}: {dict(sorted(tally.items()))}")
        print(f"   worse {len(worse)}, better {len(better)}")
        for line in worse:
            print(f"   WORSE {line}")
        for line in better[:20]:
            print(f"   better {line}")
        if len(better) > 20:
            print(f"   ... {len(better) - 20} more better")



def report_wider(rows, name, reference):
    if True:
        wide = defaultdict(Counter)
        for (strategy, local, peer), row in rows.items():
            if row["relation"] != "same" or local.split()[0] == peer.split()[0]:
                continue
            wide[strategy]["pairs"] += 1
            wide[strategy]["kept"] += row["lost"] == "-" and row["clash"] == "-"
            wide[strategy]["keptOracle"] += not lost_of(row, False) and row["clash"] == "-"
        for strategy in ("ourHost", reference, name):
            counts = wide[strategy]
            if counts["pairs"]:
                print(f"   every same-element pair of two different kinds, {strategy}: "
                      f"{counts['kept']}/{counts['pairs']} ({counts['kept'] / counts['pairs']:.1%}); "
                      f"label as bpmn-js plays both not lost {counts['keptOracle']}/{counts['pairs']}")
        churn = [row.get("churn", 0) for (strategy, _l, _p), row in rows.items()
                 if strategy == name and row["outcome"].startswith("clean")]
        print(f"   churn over {len(churn)} clean rows of {name}: max {max(churn)}, rows above 0 "
              f"{sum(c != 0 for c in churn)}")


main()

"""Spike #3037: Q1 and Q3 of plan.md section 5 from the PEER_PAIRS_RESULT lines of a pairs log.

Usage: command python3 pairs-q1.py <pairs log> [strategy,...]

Sets, as plan.md section 5 Q1 names them (both orders of each kind pair count):
  D  same element, different properties: rename/documentation, rename/attribute, rename/move
     (tasks, events, gateways), labelMove/move, label/waypoint (a flow's rename is the kind
     `label`), extension/rename and extensionItem/rename.
  S  same property: rename/rename, move/move, documentation/documentation,
     attribute/attribute, labelMove/labelMove, waypoint/waypoint; label/label (a flow rename)
     is printed on its own line.
A D pair is kept when its row has lost "-" and clash "-". An S pair is a peer win when it
lost nothing and every clash names `peer`; `local` and `neither` are printed apart.
Different-element pairs: misplaced (placed=false among clean rows), derived (placed=derived: misplaced
only in a flow DI whose merged route equals the harness's oracle route, E3c decision 1) and regressions
against ourHost (ourHost lost nothing, the strategy lost something).
Q3 over clean rows: drawn, import warnings, edgesTouch, labelsNear, churn, gate.
"""

import json
import sys
from collections import defaultdict

D_KINDS = [
    {"rename", "documentation"},
    {"rename", "attribute"},
    {"rename", "move"},
    {"labelMove", "move"},
    {"label", "waypoint"},
    {"extension", "rename"},
    {"extensionItem", "rename"},
]
S_KINDS = ["rename", "move", "documentation", "attribute", "labelMove", "waypoint"]


def results(path):
    for line in open(path):
        at = line.find("PEER_PAIRS_RESULT ")
        if at >= 0:
            yield json.loads(line[at + len("PEER_PAIRS_RESULT "):])


def kinds(row):
    return row["local"].split()[0], row["peer"].split()[0]


def d_group(row):
    local, peer = kinds(row)
    if {local, peer} not in D_KINDS or local == peer:
        return None
    return "D tasks" if row.get("element") == "task" else "D events/gateways/flows"


def s_group(row):
    local, peer = kinds(row)
    if local != peer:
        return None
    if local in S_KINDS:
        return "S"
    return "S label/label (flow rename)" if local == "label" else None


def main():
    path = sys.argv[1]
    wanted = sys.argv[2].split(",") if len(sys.argv) > 2 else None
    for result in results(path):
        rows = result["rows"]
        strategies = sorted({row["strategy"] for row in rows})
        print(f"== model {result['model']} (controlsTouch {result['controlsTouch']}, "
              f"controlsLabelsFar {result['controlsLabelsFar']}, controlWarnings {result['controlWarnings']})")
        our_lost = {(r["local"], r["peer"]): r["lost"] for r in rows if r["strategy"] == "ourHost"}
        for strategy in strategies:
            if wanted and strategy not in wanted:
                continue
            mine = [row for row in rows if row["strategy"] == strategy]
            tally = defaultdict(lambda: defaultdict(int))
            for row in mine:
                if row["relation"] != "same":
                    continue
                group = d_group(row)
                if group:
                    tally[group]["pairs"] += 1
                    tally[group]["kept"] += row["lost"] == "-" and row["clash"] == "-"
                    tally[group]["refused"] += row["outcome"] == "conflict"
                group = s_group(row)
                if group:
                    winners = {c.rsplit("=", 1)[1] for c in row["clash"].split(",")} if row["clash"] != "-" else set()
                    tally[group]["pairs"] += 1
                    tally[group]["peerWins"] += row["lost"] == "-" and winners == {"peer"}
                    tally[group]["localWins"] += "local" in winners
                    tally[group]["mixed"] += "neither" in winners
                    tally[group]["lostOther"] += row["lost"] != "-"
                    tally[group]["refused"] += row["outcome"] == "conflict"
            different = [row for row in mine if row["relation"] != "same"]
            clean = [row for row in mine if row["outcome"].startswith("clean")]
            print(f"  -- {strategy}")
            for group in sorted(tally):
                counts = dict(tally[group])
                share = counts.get("kept", counts.get("peerWins", 0)) / counts["pairs"]
                print(f"     {group:30s} {counts}  ({share:.1%})")
            print(f"     different-element: pairs {len(different)}, "
                  f"misplaced {sum('placed=false' in r['outcome'] for r in different)}, "
                  f"derived {sum('placed=derived' in r['outcome'] for r in different)}, "
                  f"regressions vs ourHost {sum(our_lost.get((r['local'], r['peer'])) == '-' and r['lost'] != '-' for r in different)}")
            print(f"     Q3 over {len(clean)} clean rows: wf=false {sum('wf=false' in r['outcome'] for r in clean)}, "
                  f"not drawn {sum(not r.get('drawn') for r in clean)}, "
                  f"warnings {sum(r.get('warnings', 0) > 0 for r in clean)}, "
                  f"edgesTouch=false {sum('edgesTouch=false' in r['outcome'] for r in clean)}, "
                  f"labelsNear=false {sum(r.get('labelsNear') is False for r in clean)}, "
                  f"churn!=0 {sum(r.get('churn', 0) != 0 for r in clean)}, "
                  f"gate!=admitted {sum(r.get('gate') != 'admitted' for r in clean)}")


main()

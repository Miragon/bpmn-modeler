"""Spike #3037, E3c: the derived route against the bpmn-js oracle.

Usage: python3 e3c-oracle.py <log or jsonl with ROUTE_ORACLE_RESULT lines>... [--rows]

Per model (small, gateway, lanes, fuzz) and class (move/move, move/waypoint, waypoint/move):
- identical: the host merged, its gate admitted, and the flow's route is the oracle's within 1 px per waypoint
  with as many waypoints;
- refused: the host refused (line merge or gate), so the page edit is dropped with a notice;
- differs: admitted, but the route is not the oracle's (the no-go case).
Also: what today's ourHost made of the same pair (`today`), whether the derivation found a route (`plan`), whether
every other edge and shape of the merged text is the oracle's (`otherEdgesSame`), and for waypoint/move the
literal peer-first order (`peerFirstOutcome`).
"""
import json
import sys
from collections import Counter, defaultdict

CLASSES = ("move/move", "move/waypoint", "waypoint/move")


def rows(paths):
    for path in paths:
        for line in open(path):
            at = line.find("ROUTE_ORACLE_RESULT ")
            if at >= 0:
                yield json.loads(line[at + len("ROUTE_ORACLE_RESULT "):])


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    show_rows = "--rows" in sys.argv
    by_model = defaultdict(list)
    for row in rows(args):
        by_model[row["model"]].append(row)
    total = Counter()
    for model, results in by_model.items():
        print(f"== {model}: {len(results)} cases")
        for cls in CLASSES:
            of_class = [r for r in results if r["cls"] == cls]
            if not of_class:
                continue
            outcome = Counter(r["outcome"] for r in of_class)
            today = Counter(r["today"] for r in of_class)
            plan = Counter(r["plan"] for r in of_class)
            refused = Counter(r["verdict"] for r in of_class if r["outcome"] == "refused")
            other = Counter(str(r.get("otherEdgesSame")) for r in of_class if r["outcome"] != "refused")
            print(f"   {cls:14s} {dict(outcome)}")
            print(f"   {'':14s} today {dict(today)}; plan {dict(plan)}; refused by {dict(refused)}; "
                  f"other edges and shapes as the oracle {dict(other)}")
            core_differs = sum(1 for r in of_class if r["verdict"] != r["coreVerdict"])
            if core_differs:
                print(f"   {'':14s} core gate answers otherwise on {core_differs}")
            if cls == "waypoint/move":
                literal = Counter(r.get("peerFirstOutcome") for r in of_class)
                print(f"   {'':14s} literal peer-first oracle {dict(literal)}")
            for r in of_class:
                total[(cls, r["outcome"])] += 1
                total[("all", r["outcome"])] += 1
                if r["outcome"] == "differs" or (show_rows and r["outcome"] != "identical"):
                    print(f"      {r['outcome']} {r['verdict']} plan={r['plan']} {r['local']} x {r['peer']}")
                    print(f"         oracle  {r['oracle']}")
                    print(f"         merged  {r['merged']}")
                    print(f"         derived {r['derived']}")
                    print(f"         theirs  {r['theirs']} / ours {r['ours']}")
        n = len(results)
        identical = sum(1 for r in results if r["outcome"] == "identical")
        differs = sum(1 for r in results if r["outcome"] == "differs")
        print(f"   total identical {identical}/{n} ({100 * identical / n:.1f} %), differs {differs}, "
              f"refused {n - identical - differs}")
    n = sum(v for (c, _), v in total.items() if c == "all")
    if n:
        identical = total[("all", "identical")]
        print(f"== all models: identical {identical}/{n} ({100 * identical / n:.1f} %), "
              f"differs {total[('all', 'differs')]}, refused {total[('all', 'refused')]}")


main()

"""Spike #3037, E3c: the pairs run of ourHostDerivedRoute against today's ourHost, joined with the route oracle.

Usage: command python3 e3c-pairs.py <pairs jsonl> <oracle log>... [--rows]

Per model:
- different elements (relation != same): kept (merged, lost "-", clash "-"), refused, mixed (merged with a clash
  named `neither`, `local` or `peer`), lost, misplaced (`placed=false`), for ourHost and ourHostDerivedRoute,
  and every row whose category changed;
- route pairs (route-pairs-e0.py's set): today's category, the derived strategy's, and for a merged derived row
  whether the oracle row of the same pair is `identical` (the merged route is bpmn-js's) — the pairs harness
  logs no route, the oracle spec merges the same edits (move 0,+-80, bend +-30 at the middle) through the same
  `mergeCrossingEdit` and gate;
- a misplaced derived row is explained when its only misplaced id is the route pair's flow DI and the oracle
  row is identical: `misplacedElements` places a block both sides changed only where it equals a side or mixes
  their fields, and a derived route is neither by design;
- silent mixes left: merged derived rows with a mixed value that no identical oracle row explains.
Refusal reasons come from the page strategy's `host=` note (pageDerivedRoute).
"""
import json
import re
import sys
from collections import Counter, defaultdict
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path

_spec = spec_from_file_location("route_pairs_e0", Path(__file__).with_name("route-pairs-e0.py"))
_route = module_from_spec(_spec)
_argv, sys.argv = sys.argv, ["route-pairs-e0.py", "/dev/null"]
_spec.loader.exec_module(_route)
sys.argv = _argv

TODAY, DERIVED, PAGE = "ourHost", "ourHostDerivedRoute", "pageDerivedRoute"


def category(row):
    if row["outcome"].startswith("conflict"):
        return "refused"
    clashes = [] if row["clash"] == "-" else row["clash"].split(",")
    if any(c.rsplit("=", 1)[1] in ("neither", "local", "peer") for c in clashes):
        return "mixed"
    return "kept" if row["lost"] == "-" else "lost"


def refusal(rows, local, peer):
    page = rows.get((PAGE, local, peer))
    host = re.search(r"host=(\S+)", page.get("page", "")) if page else None
    first = host.group(1).split(",")[0] if host else "?"
    return first.split(":", 1)[1] if first.startswith("dropped:") else first


def oracle_rows(paths):
    found = {}
    for path in paths:
        for line in open(path):
            at = line.find("ROUTE_ORACLE_RESULT ")
            if at < 0:
                continue
            r = json.loads(line[at + len("ROUTE_ORACLE_RESULT "):])
            key = (r["model"], " ".join(r["local"].split()[:2]), " ".join(r["peer"].split()[:2]))
            found[key] = r
    return found


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    show = "--rows" in sys.argv
    oracle = oracle_rows(args[1:])
    rows_by_model, order = defaultdict(dict), []
    for line in open(args[0]):
        at = line.find("PEER_PAIRS_RESULT ")
        if at < 0:
            continue
        result = json.loads(line[at + len("PEER_PAIRS_RESULT "):])
        if result["model"] not in rows_by_model:
            order.append(result["model"])
        for row in result["rows"]:
            rows_by_model[result["model"]].setdefault((row["strategy"], row["local"], row["peer"]), row)
    for model in order:
        rows = rows_by_model[model]
        flows = _route.flows_of(model)
        pairs = sorted({(l, p) for (s, l, p), r in rows.items() if s == TODAY and r["relation"] != "same"})
        print(f"== {model}: {len(pairs)} different-element pairs")
        for name in (TODAY, DERIVED):
            tally = Counter(category(rows[(name, l, p)]) for l, p in pairs)
            misplaced = sum("placed=false" in rows[(name, l, p)]["outcome"] for l, p in pairs)
            refused = Counter(refusal(rows, l, p) for l, p in pairs if category(rows[(name, l, p)]) == "refused")
            print(f"   {name:20s} {dict(sorted(tally.items()))} misplaced {misplaced}"
                  + (f" refused by (page host) {dict(refused)}" if name == DERIVED else ""))
        route = {}
        for l, p in pairs:
            found = _route.route_flow(l, p, flows)
            if found:
                route[(l, p)] = found
        changed = Counter()
        unexplained = []
        for l, p in pairs:
            today, derived = rows[(TODAY, l, p)], rows[(DERIVED, l, p)]
            before, after = category(today), category(derived)
            o = oracle.get((model, l, p))
            in_route = (l, p) in route
            if after == "mixed" or "placed=false" in derived["outcome"]:
                flow = route.get((l, p), (None, None))[1]
                mis = re.search(r"misplaced=(\S+)", derived["outcome"])
                mis_ids = mis.group(1).split(",") if mis else []
                clash_ids = {c.split(".")[0] for c in ([] if derived["clash"] == "-" else derived["clash"].split(","))
                             if c.rsplit("=", 1)[1] in ("neither", "local", "peer")}
                explained = (in_route and o is not None and o["outcome"] == "identical"
                             and set(mis_ids) <= {f"{flow}_di"} and clash_ids <= {flow})
                if not explained:
                    unexplained.append((l, p, derived["outcome"], derived["clash"], o and o["outcome"]))
            if before != after:
                changed[(before, after, "route pair" if in_route else "other")] += 1
        print(f"   changed category (today -> derived): {dict(changed)}")
        by_class = defaultdict(Counter)
        for (l, p), (cls, flow) in route.items():
            derived = rows[(DERIVED, l, p)]
            o = oracle.get((model, l, p))
            if derived["outcome"].startswith("conflict"):
                state = f"refused:{refusal(rows, l, p)} (oracle spec {o['verdict'] if o else 'no row'})"
            else:
                state = f"merged, oracle {o['outcome'] if o else 'no row'}"
            by_class[cls][(category(rows[(TODAY, l, p)]), state)] += 1
        print(f"   route pairs: {len(route)}")
        for cls in ("move/move", "move/waypoint", "waypoint/move"):
            print(f"     {cls:14s} " + "; ".join(f"today {a} -> {b}: {n}" for (a, b), n in sorted(by_class[cls].items())))
        print(f"   mixed or misplaced derived rows not explained by an identical oracle route: {len(unexplained)}")
        for u in unexplained if show else unexplained[:10]:
            print(f"     {u}")


main()

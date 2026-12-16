"""Spike #3037, E0: pairs that touch the two ends of one flow, and what ourHost makes of them.

Usage: command python3 route-pairs-e0.py <pairs jsonl> [out.json] [strategy]

A route pair is a different-element pair of kinds move x move (the two ends of one flow), move x waypoint or
waypoint x move (a move of one end of the bent flow). For each, the strategy's row (default ourHost) is read:
- `silentMix`: merged, the flow's route clashes with winner `neither`, no notice (an offline host strategy gives none);
- `oneSideWins`: merged, the flow's route clashes with winner `local` or `peer` (a silent loss as well);
- `bothKept`: merged, nothing lost and no clash on the flow;
- `refused:<reason>`: refused with a notice; the reason is the one the page host (`pageLineMergeOnly`, which the
  proof shows ends where ourHost does) gave for the pair's first sync, `?` without that row.
Flows come from the models' `sequenceFlow` lines in apps/bpmn-webview/src/__fixtures__.
"""
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

FIXTURES = Path(__file__).resolve().parent.parent / "apps/bpmn-webview/src/__fixtures__"
FLOW = re.compile(r'<bpmn:sequenceFlow id="([^"]+)"[^>]*?sourceRef="([^"]+)" targetRef="([^"]+)"')


def flows_of(model):
    if model == "small":
        text = (FIXTURES / "c7-order-process.ts").read_text()
    else:
        text = (FIXTURES / "pairModels.ts").read_text()
        start = text.index("export const GATEWAY_PAIRS_XML" if model == "gateway" else "export const LANES_PAIRS_XML")
        text = text[start:text.index("</bpmn:definitions>", start)]
    return {flow: (source, target) for flow, source, target in FLOW.findall(text)}


def route_flow(local, peer, flows):
    """(class, flow) when the pair touches the two ends of one flow, else None."""
    (lk, lid), (pk, pid) = local.split(" ", 1), peer.split(" ", 1)
    if lk == pk == "move":
        for flow, ends in flows.items():
            if {lid, pid} == set(ends) and lid != pid:
                return "move/move", flow
    if lk == "move" and pk == "waypoint" and lid in flows.get(pid, ()):
        return "move/waypoint", pid
    if lk == "waypoint" and pk == "move" and pid in flows.get(lid, ()):
        return "waypoint/move", lid
    return None


def clash_on(row, flow):
    for clash in ([] if row["clash"] == "-" else row["clash"].split(",")):
        prop, winner = clash.rsplit("=", 1)
        if prop == f"{flow}.di.waypoint[]":
            return winner
    return None


def main():
    path = sys.argv[1]
    out = sys.argv[2] if len(sys.argv) > 2 else None
    strategy = sys.argv[3] if len(sys.argv) > 3 else "ourHost"
    rows_by_model = defaultdict(dict)
    order = []
    for line in open(path):
        at = line.find("PEER_PAIRS_RESULT ")
        if at < 0:
            continue
        result = json.loads(line[at + len("PEER_PAIRS_RESULT "):])
        if result["model"] not in rows_by_model:
            order.append(result["model"])
        for row in result["rows"]:
            rows_by_model[result["model"]].setdefault((row["strategy"], row["local"], row["peer"]), row)
    report = {}
    for model in order:
        rows = rows_by_model[model]
        flows = flows_of(model)
        tally = Counter()
        pairs = []
        for (name, local, peer), row in sorted(rows.items()):
            if name != strategy or row["relation"] == "same":
                continue
            found = route_flow(local, peer, flows)
            if not found:
                continue
            kind, flow = found
            winner = clash_on(row, flow)
            if row["outcome"].startswith("conflict"):
                page = rows.get(("pageLineMergeOnly", local, peer))
                host = re.search(r"host=(\S+)", page.get("page", "")) if page else None
                first = host.group(1).split(",")[0] if host else "?"
                category = f"refused:{first.split(':', 1)[1] if first.startswith('dropped:') else first}"
            elif winner == "neither":
                category = "silentMix"
            elif winner in ("local", "peer"):
                category = f"oneSideWins:{winner}"
            elif row["lost"] == "-":
                category = "bothKept"
            else:
                category = "lost:" + row["lost"]
            tally[(kind, category)] += 1
            pairs.append({"local": local, "peer": peer, "class": kind, "flow": flow, "category": category,
                          "relation": row["relation"], "outcome": row["outcome"].split()[0],
                          "lost": row["lost"], "clash": row["clash"]})
        print(f"== {model} {strategy}: {len(pairs)} route pairs at the two ends of one flow")
        for kind in ("move/move", "move/waypoint", "waypoint/move"):
            line = {cat: n for (k, cat), n in sorted(tally.items()) if k == kind}
            print(f"   {kind:14s} {line}")
        route_keys = {(p["local"], p["peer"]) for p in pairs}
        other_mixes = [f"{local} x {peer} ({row['relation']}): {row['clash']}"
                       for (name, local, peer), row in sorted(rows.items())
                       if name == strategy and not row["outcome"].startswith("conflict")
                       and "=neither" in row["clash"] and (local, peer) not in route_keys]
        print(f"   other merged rows with a mixed value (any relation): {len(other_mixes)}")
        for line in other_mixes:
            print(f"     {line}")
        by_cat = Counter(p["category"] for p in pairs)
        print(f"   total {dict(sorted(by_cat.items()))}")
        for p in pairs:
            if p["category"] == "silentMix":
                print(f"     silentMix {p['class']:14s} {p['local']} x {p['peer']} ({p['flow']})")
        report[model] = {
            "flows": {f: list(e) for f, e in flows.items()},
            "silentMix": [p for p in pairs if p["category"] == "silentMix"],
            "routePairs": pairs,
        }
    if out:
        Path(out).write_text(json.dumps({"strategy": strategy, "source": path, "models": report}, indent=2) + "\n")


main()

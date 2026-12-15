"""Spike #3037, W1: Q1, Q3 and Q5 (Way 1b) of plan.md section 5 for the element-merge strategies.

Usage: command python3 w1-pairs.py <pairs log> [strategy,...]

D and S are pairs-q1.py's sets, copied unchanged. Added for Way 1:
- notice: a row whose strategy refused (outcome conflict: today's sameLines notice) or whose
  note names the element in peerWon (the element merge's notice).
- silent loss: a row that lost a local property (lost "local:" or a clash the local side did
  not win) without a notice naming that element.
- reverted peer: a row that lost a peer property (lost "peer:"/"both:") or a clash the peer
  did not win, outside a refusal.
- Q5 undo verdicts from the `undo` field (elementMerge rows of same-element pairs whose
  crossing kept the local edit): per revert merge (line, way1, element).
"""

import json
import sys
from collections import defaultdict, Counter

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


def entries(field):
    return [] if field == "-" else field.split(",")


def clashes(row):
    return [c.rsplit("=", 1) for c in entries(row["clash"])]


def peer_won_ids(row):
    note = row.get("note", "")
    for part in note.split():
        if part.startswith("peerWon="):
            return set(part[len("peerWon="):].split(","))
    return set()


def element_of(entry):
    # "<side>:<id>.<property>" or "<id>.<property>" (a clash); DI ids count under their model id
    body = entry.split(":", 1)[1] if ":" in entry.split(".", 1)[0] else entry
    return body.split(".", 1)[0]


def local_losses(row):
    lost = [element_of(e) for e in entries(row["lost"]) if e.startswith("local:")]
    lost += [element_of(c) for c, winner in clashes(row) if winner != "local"]
    return lost


def peer_losses(row):
    lost = [e for e in entries(row["lost"]) if not e.startswith("local:")]
    lost += [f"{c}={winner}" for c, winner in clashes(row) if winner != "peer"]
    return lost


def refused(row):
    return row["outcome"] == "conflict"


def told(row, element):
    return refused(row) or element in peer_won_ids(row) or row.get("gate", "admitted") != "admitted"


def main():
    path = sys.argv[1]
    wanted = sys.argv[2].split(",") if len(sys.argv) > 2 else ["ourHost", "elementMerge", "elementOnly"]
    for result in results(path):
        rows = result["rows"]
        print(f"== model {result['model']} (controlsTouch {result['controlsTouch']}, "
              f"controlsLabelsFar {result['controlsLabelsFar']}, controlWarnings {result['controlWarnings']}, "
              f"mergeAndCheckS {result.get('mergeAndCheckS')})")
        our = {(r["local"], r["peer"]): r for r in rows if r["strategy"] == "ourHost"}
        for strategy in wanted:
            mine = [row for row in rows if row["strategy"] == strategy]
            if not mine:
                continue
            print(f"  -- {strategy}")
            tally = defaultdict(Counter)
            by_kind = defaultdict(Counter)
            for row in mine:
                if row["relation"] != "same":
                    continue
                local, peer = kinds(row)
                group = d_group(row)
                if group:
                    kept = row["lost"] == "-" and row["clash"] == "-"
                    tally[group]["pairs"] += 1
                    tally[group]["kept"] += kept
                    tally[group]["refused"] += refused(row)
                    key = f"{group[:1]} {'/'.join(sorted([local, peer]))} {row.get('element')}"
                    by_kind[key]["pairs"] += 1
                    by_kind[key]["kept"] += kept
                    by_kind[key]["refused"] += refused(row)
                group = s_group(row)
                if group:
                    winners = {w for _, w in clashes(row)}
                    peer_wins = row["lost"] == "-" and winners == {"peer"}
                    element = row["local"].split()[1]
                    tally[group]["pairs"] += 1
                    tally[group]["peerWins"] += peer_wins
                    tally[group]["peerWinsTold"] += peer_wins and told(row, element)
                    tally[group]["noClashRecorded"] += not winners and row["lost"] == "-"
                    tally[group]["localWins"] += "local" in winners
                    tally[group]["mixed"] += "neither" in winners
                    tally[group]["lostOther"] += row["lost"] != "-"
                    tally[group]["refused"] += refused(row)
                    key = f"S {local} {row.get('element')}"
                    by_kind[key]["pairs"] += 1
                    by_kind[key]["peerWinsTold"] += peer_wins and told(row, element)
                    by_kind[key]["mixed"] += "neither" in winners
                    by_kind[key]["localWins"] += "local" in winners
            for group in sorted(tally):
                counts = dict(tally[group])
                share = counts.get("kept", counts.get("peerWinsTold", 0)) / counts["pairs"]
                print(f"     {group:30s} {counts}  ({share:.1%})")
            for key in sorted(by_kind):
                print(f"        {key:45s} {dict(by_kind[key])}")
            silent = [r for r in mine if any(not told(r, e) for e in local_losses(r))]
            reverted = [r for r in mine if not refused(r) and peer_losses(r)]
            print(f"     silent local losses: {len(silent)} rows "
                  f"(same {sum(r['relation'] == 'same' for r in silent)}, "
                  f"other {sum(r['relation'] != 'same' for r in silent)})")
            for r in silent[:12]:
                print(f"        silent: {r['local']} / {r['peer']} [{r['relation']}] lost={r['lost']} "
                      f"clash={r['clash']} note={r.get('note', '-')}")
            print(f"     reverted/mixed peer values (non-refused): {len(reverted)} rows "
                  f"(same {sum(r['relation'] == 'same' for r in reverted)}, "
                  f"other {sum(r['relation'] != 'same' for r in reverted)})")
            for r in reverted[:12]:
                print(f"        peer: {r['local']} / {r['peer']} [{r['relation']}] {peer_losses(r)} note={r.get('note', '-')}")
            different = [row for row in mine if row["relation"] != "same"]
            regress = [r for r in different
                       if our.get((r["local"], r["peer"]), {}).get("lost") == "-" and r["lost"] != "-"]
            changed = [r for r in different
                       if (our[(r["local"], r["peer"])]["outcome"], our[(r["local"], r["peer"])]["lost"])
                       != (r["outcome"], r["lost"])]
            print(f"     different-element: pairs {len(different)}, "
                  f"misplaced {sum('placed=false' in r['outcome'] for r in different)}, "
                  f"regressions vs ourHost {len(regress)}, rows differing from ourHost {len(changed)}")
            clean = [row for row in mine if row["outcome"].startswith("clean")]
            print(f"     Q3 over {len(clean)} clean rows: wf=false {sum('wf=false' in r['outcome'] for r in clean)}, "
                  f"not drawn {sum(not r.get('drawn') for r in clean)}, "
                  f"warnings {sum(r.get('warnings', 0) > 0 for r in clean)}, "
                  f"edgesTouch=false {sum('edgesTouch=false' in r['outcome'] for r in clean)}, "
                  f"labelsNear=false {sum(r.get('labelsNear') is False for r in clean)}, "
                  f"churn!=0 {sum(r.get('churn', 0) != 0 for r in clean)}, "
                  f"gate!=admitted {sum(r.get('gate') != 'admitted' for r in clean)}")
            ours_clean = {(r["local"], r["peer"]) for r in rows if r["strategy"] == "ourHost" and r["outcome"].startswith("clean")}
            new_clean = [r for r in clean if (r["local"], r["peer"]) not in ours_clean]
            print(f"     Q3 over the {len(new_clean)} clean rows ourHost refused: "
                  f"wf=false {sum('wf=false' in r['outcome'] for r in new_clean)}, "
                  f"not drawn {sum(not r.get('drawn') for r in new_clean)}, "
                  f"warnings {sum(r.get('warnings', 0) > 0 for r in new_clean)}, "
                  f"edgesTouch=false {sum('edgesTouch=false' in r['outcome'] for r in new_clean)}, "
                  f"labelsNear=false {sum(r.get('labelsNear') is False for r in new_clean)}, "
                  f"churn!=0 {sum(r.get('churn', 0) != 0 for r in new_clean)}, "
                  f"gate!=admitted {sum(r.get('gate') != 'admitted' for r in new_clean)}")
            for r in new_clean:
                if ('edgesTouch=false' in r['outcome'] or r.get('labelsNear') is False or r.get('warnings', 0) > 0
                        or r.get('churn', 0) != 0 or not r.get('drawn') or r.get('gate') != 'admitted'):
                    print(f"        Q3 miss: {r['local']} / {r['peer']} {r['outcome']} labelsNear={r.get('labelsNear')} "
                          f"churn={r.get('churn')} warnings={r.get('warnings')} gate={r.get('gate')}")
            notes = Counter(r.get("note", "-").split()[0] + (" " + r["note"].split()[1].split("=")[0] if len(r.get("note", "").split()) > 1 else "") for r in mine)
            print(f"     notes: {dict(notes)}")
            layout = [r for r in mine if "pageWonLayout" in r.get("note", "")]
            print(f"     pageWonLayout rows: {len(layout)}")
            undo = [r for r in mine if "undo" in r]
            if undo:
                print(f"     Q5 undo on {len(undo)} rows (crossing kept the local edit)")
                for group_name, pick in [("D", d_group), ("S", s_group), ("other same", lambda r: not d_group(r) and not s_group(r))]:
                    chosen = [r for r in undo if pick(r)]
                    if not chosen:
                        continue
                    per = defaultdict(Counter)
                    for r in chosen:
                        for part in r["undo"].split():
                            name, verdict = part.split(":")[:2]
                            per[name][verdict] += 1
                            if len(part.split(":")) > 3 and part.split(":")[3] not in ("admitted", "same"):
                                per[name]["gateRefused"] += 1
                    print(f"        {group_name} ({len(chosen)}): " + "; ".join(f"{n} {dict(c)}" for n, c in per.items()))
                for r in undo:
                    if "peerReverted" in r["undo"] or "unreadable" in r["undo"]:
                        print(f"        undo miss: {r['local']} / {r['peer']} {r['undo']}")


main()

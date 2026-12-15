"""Spike #3037, Way 2: replay outcomes per kind and Q5 undo probe from the pageReplay rows of a pairs log.

Usage: command python3 w2-replay-q1.py <pairs log> [page strategy, default pageReplay]

Reads the `page` note of each pageReplay row (replay=..., loss=, hostDropped=, undo=...) and prints per
model: the replay outcome per local kind over all pairs and over same-element pairs; D and S sets
(as pairs-q1.py) with the notice each S pair got; the undo probe tallies.
"""

import json
import re
import sys
from collections import Counter, defaultdict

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


def note_fields(note):
    fields = {}
    for part in note.split(" "):
        if "=" in part:
            key, value = part.split("=", 1)
            fields[key] = value
        else:
            fields[part] = True
    return fields


def replay_outcome(fields):
    replay = fields.get("replay", "missing")
    if replay.startswith("notReplayable"):
        return "notReplayable"
    if replay in ("none", "missing", "empty"):
        return replay
    outcomes = {step.split(":")[1] for part in replay.split(";") for step in part.split("+")}
    for name in ("threw", "dropped", "applied", "alreadyThere"):
        if name in outcomes:
            return name
    return replay


def group_of(row):
    local, peer = kinds(row)
    if row["relation"] != "same":
        return None
    if local != peer and {local, peer} in D_KINDS:
        return "D tasks" if row.get("element") == "task" else "D events/gateways/flows"
    if local == peer and local in S_KINDS:
        return "S"
    if local == peer == "label":
        return "S label/label (flow rename)"
    return None


def main():
    strategy = sys.argv[2] if len(sys.argv) > 2 else "pageReplay"
    for result in results(sys.argv[1]):
        rows = [row for row in result["rows"] if row["strategy"] == strategy]
        print(f"== model {result['model']} ({len(rows)} {strategy} rows, pageS {result['pageS']})")
        by_kind = defaultdict(Counter)
        by_kind_same = defaultdict(Counter)
        flags = Counter()
        for row in rows:
            fields = note_fields(row.get("page", ""))
            local, _ = kinds(row)
            outcome = replay_outcome(fields)
            by_kind[local][outcome] += 1
            if row["relation"] == "same":
                by_kind_same[local][outcome] += 1
            for flag in ("madeDiffers", "hostDiffers", "skipped:"):
                if flag in fields:
                    flags[flag] += 1
        print("  replay outcome per local kind, all pairs:")
        for kind in sorted(by_kind):
            print(f"    {kind:14s} {dict(by_kind[kind])}")
        print("  replay outcome per local kind, same-element pairs:")
        for kind in sorted(by_kind_same):
            print(f"    {kind:14s} {dict(by_kind_same[kind])}")
        print(f"  flags: {dict(flags)}")

        groups = defaultdict(Counter)
        for row in rows:
            group = group_of(row)
            if not group:
                continue
            fields = note_fields(row.get("page", ""))
            tally = groups[group]
            tally["pairs"] += 1
            kept = row["lost"] == "-" and row["clash"] == "-"
            winners = {c.rsplit("=", 1)[1] for c in row["clash"].split(",")} if row["clash"] != "-" else set()
            outcome = replay_outcome(fields)
            tally[f"replay {outcome}"] += 1
            if group.startswith("D"):
                tally["kept"] += kept
                if kept and int(fields.get("hostDropped", 0)) > 0:
                    tally["kept, host announced a drop (wrong notice)"] += 1
            else:
                peer_wins = row["lost"] == "-" and winners == {"peer"}
                tally["peerWins"] += peer_wins
                tally["localWins"] += "local" in winners
                tally["mixed"] += "neither" in winners
                notice = int(fields.get("loss", 0)) > 0 or int(fields.get("hostDropped", 0)) > 0
                tally["peerWins with a notice"] += peer_wins and notice
                tally["peerWins with a page localEdit loss"] += peer_wins and int(fields.get("loss", 0)) > 0
                tally["peerWins, no notice"] += peer_wins and not notice
        for group in sorted(groups):
            print(f"  {group}: {dict(groups[group])}")
        # Misses per D kind pair, to name what is lost.
        misses = Counter()
        for row in rows:
            group = group_of(row)
            if group and group.startswith("D") and not (row["lost"] == "-" and row["clash"] == "-"):
                fields = note_fields(row.get("page", ""))
                misses[f"{group} | {row['local'].split()[0]}/{row['peer'].split()[0]} {row.get('element')} | {replay_outcome(fields)}"] += 1
        if misses:
            print("  D misses (group | local/peer class | replay):")
            for key, count in sorted(misses.items()):
                print(f"    {count:3d}  {key}")

        undo = Counter()
        for row in rows:
            fields = note_fields(row.get("page", ""))
            if "undo" not in fields:
                continue
            group = group_of(row) or ("same other" if row["relation"] == "same" else "different")
            undo[f"{group} undo={fields['undo']}"] += 1
            undo[f"{group} redo={fields.get('redo')}"] += 1
            undo[f"{group} hint={fields.get('hint')}"] += 1
        if undo:
            print("  undo probe:")
            for key, count in sorted(undo.items()):
                print(f"    {count:4d}  {key}")


main()

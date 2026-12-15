"""Spike #3037, Way 2 behind the line merge: harness proof, composite split, hard gates.

Usage: command python3 composite-q1.py <pairs log or jsonl> [composite strategy] [proof strategy]

Reads the PEER_PAIRS_RESULT lines (as pairs-q1.py) and prints per model:

1. Proof (step 1): `pageLineMergeOnly` (core merge host, replay off) against `ourHost`, pair by
   pair: same `lost` and same `clash` (ids of appended elements normalised, as the harness check
   of results-harness.md did), and the same refusal (ourHost `conflict` <=> the host dropped the
   page's first sync). Mismatches are listed.
2. Composite (`pageReplayBehindLineMerge`): Q1 sets D and S as pairs-q1.py, split by what the host
   made of the page's first sync (`merged` = the line merge decided, `dropped:*` = refused, the
   replay decided); S with the notice each pair got.
2b. Replay only on refusal: composite rows by the host's verdict on the first sync, the gate's
   decisions (`gate=`, replay or skipped per import) and whether the replay acted (applied or
   dropped a step). A replay that acts where the host merged, or a refusal the gate skipped, is
   listed as a violation.
3. Hard gates over every row of each crossing strategy: silent local loss (a local property lost,
   no page loss report and no host drop), silent mixed value (a clash `neither`, no notice), peer
   properties lost, undo probe reverting a peer, harness flags (hostDiffers, baseWrong,
   firstSyncAt, openedDiffers, madeDiffers).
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
RANDOM_ID = re.compile(r"(Flow|Activity|Task|BPMNShape_Activity|BPMNEdge_Flow)_[0-9a-z]{7}")
CROSSING_STRATEGIES = ["pageReplay", "pageReplayBehindLineMerge", "pageLineMergeOnly"]


def results(path):
    for line in open(path):
        at = line.find("PEER_PAIRS_RESULT ")
        if at >= 0:
            yield json.loads(line[at + len("PEER_PAIRS_RESULT "):])


def kinds(row):
    return row["local"].split()[0], row["peer"].split()[0]


def note_fields(note):
    fields = {}
    for part in (note or "").split(" "):
        if "=" in part:
            key, value = part.split("=", 1)
            fields[key] = value
        elif part:
            fields[part] = True
    return fields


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


def normalised(value):
    return ",".join(sorted(RANDOM_ID.sub(r"\1_*", part) for part in value.split(",")))


def winners_of(row):
    return {c.rsplit("=", 1)[1] for c in row["clash"].split(",")} if row["clash"] != "-" else set()


def notice_of(fields):
    return int(fields.get("loss", 0)) > 0 or int(fields.get("hostDropped", 0)) > 0


def first_host_outcome(fields):
    host = fields.get("host", "none")
    first = host.split(",")[0]
    return "merged" if first in ("merged", "alreadyMerged") else (
        "refused" if first.startswith("dropped") else first)


def proof(rows, proof_name):
    ours = {(r["local"], r["peer"]): r for r in rows if r["strategy"] == "ourHost"}
    mine = [r for r in rows if r["strategy"] == proof_name]
    if not mine:
        print(f"  proof: no {proof_name} rows")
        return
    tally = Counter()
    mismatches = []
    for row in mine:
        base = ours[(row["local"], row["peer"])]
        fields = note_fields(row.get("page"))
        refused_ours = base["outcome"] == "conflict"
        refused_page = int(fields.get("hostDropped", 0)) > 0
        same_lost = normalised(row["lost"]) == normalised(base["lost"])
        same_clash = normalised(row["clash"]) == normalised(base["clash"])
        same_refusal = refused_ours == refused_page
        tally["pairs"] += 1
        tally["same lost+clash+refusal"] += same_lost and same_clash and same_refusal
        tally["same lost+clash (raw ids)"] += row["lost"] == base["lost"] and row["clash"] == base["clash"]
        tally["ourHost refused"] += refused_ours
        tally["page host dropped"] += refused_page
        for flag in ("hostDiffers", "baseWrong", "openedDiffers", "madeDiffers"):
            tally[flag] += flag in fields
        tally["firstSyncAt mismatch"] += "firstSyncAt" in fields
        if not (same_lost and same_clash and same_refusal):
            mismatches.append(
                f"{row['local']} x {row['peer']}: ourHost {base['outcome'].split()[0]} lost={base['lost']} "
                f"clash={base['clash']} | page lost={row['lost']} clash={row['clash']} note={row.get('page')}")
    print(f"  proof {proof_name} vs ourHost: {dict(tally)}")
    for line in mismatches[:40]:
        print(f"    MISMATCH {line}")
    if len(mismatches) > 40:
        print(f"    ... {len(mismatches) - 40} more")


def composite(rows, name):
    mine = [r for r in rows if r["strategy"] == name]
    if not mine:
        print(f"  composite: no {name} rows")
        return
    groups = defaultdict(Counter)
    misses = Counter()
    for row in mine:
        group = group_of(row)
        if not group:
            continue
        fields = note_fields(row.get("page"))
        decided = first_host_outcome(fields)
        tally = groups[group]
        tally["pairs"] += 1
        tally[f"host {decided}"] += 1
        if group.startswith("D"):
            kept = row["lost"] == "-" and row["clash"] == "-"
            tally["kept"] += kept
            tally[f"kept, host {decided}"] += kept
            if not kept:
                misses[f"{group} | {kinds(row)[0]}/{kinds(row)[1]} {row.get('element')} | host {decided} | lost={row['lost']} clash={row['clash']} | {fields.get('replay')}"] += 1
        else:
            winners = winners_of(row)
            peer_wins = row["lost"] == "-" and winners == {"peer"}
            tally["peerWins"] += peer_wins
            tally["peerWins with a notice"] += peer_wins and notice_of(fields)
            tally["peerWins with a page localEdit loss"] += peer_wins and int(fields.get("loss", 0)) > 0
            tally["localWins"] += "local" in winners
            tally["mixed"] += "neither" in winners
            tally["mixed with a notice"] += "neither" in winners and notice_of(fields)
            tally["lostOther"] += row["lost"] != "-"
            if not peer_wins:
                misses[f"{group} | {kinds(row)[0]} {row.get('element')} | host {decided} | lost={row['lost']} clash={row['clash']} | notice={notice_of(fields)}"] += 1
    for group in sorted(groups):
        counts = groups[group]
        share = counts.get("kept", counts.get("peerWins", 0)) / counts["pairs"]
        print(f"  {name} {group}: {dict(counts)}  ({share:.1%})")
    if misses:
        print(f"  {name} misses:")
        for key, count in sorted(misses.items()):
            print(f"    {count:3d}  {key}")


def gate_check(rows, name):
    mine = [r for r in rows if r["strategy"] == name]
    if not mine:
        return
    tally = Counter()
    violations = []
    for row in mine:
        fields = note_fields(row.get("page"))
        decided = first_host_outcome(fields)
        gate = fields.get("gate", "absent")
        replay = fields.get("replay", "none")
        acted = bool(re.search(r":(applied|dropped|threw)", replay))
        tally[f"host {decided} | gate {gate} | replay {'acted' if acted else 'idle'}"] += 1
        if (decided == "merged" and (acted or "replay" in gate.split("+"))) or (
                decided == "refused" and "replay" not in gate.split("+")):
            violations.append(f"{row['local']} x {row['peer']}: {row.get('page')}")
    print(f"  replay-on-refusal check {name}:")
    for key, count in sorted(tally.items()):
        print(f"    {count:5d}  {key}")
    print(f"    violations {len(violations)}")
    for line in violations[:20]:
        print(f"      {line}")


def gates(rows, name):
    mine = [r for r in rows if r["strategy"] == name]
    if not mine:
        return
    tally = Counter()
    examples = defaultdict(list)
    for row in mine:
        fields = note_fields(row.get("page"))
        lost = row["lost"].split(",") if row["lost"] != "-" else []
        local_lost = [p for p in lost if p.startswith("local:")]
        peer_lost = [p for p in lost if p.startswith("peer:")]
        winners = winners_of(row)
        notice = notice_of(fields)
        relation = row["relation"]
        if local_lost:
            tally[f"local lost ({relation})"] += 1
            if not notice:
                tally["SILENT local loss"] += 1
                examples["SILENT local loss"].append(f"{row['local']} x {row['peer']}: {row['lost']} | {row.get('page')}")
        if "neither" in winners and not notice:
            tally["SILENT mixed value"] += 1
            examples["SILENT mixed value"].append(f"{row['local']} x {row['peer']}: {row['clash']} | host={fields.get('host')}")
        if "local" in winners:
            tally["local wins a clash"] += 1
            examples["local wins a clash"].append(f"{row['local']} x {row['peer']}: {row['clash']} | {row.get('page')}")
        if peer_lost:
            tally["peer properties lost"] += 1
            examples["peer properties lost"].append(f"{row['local']} x {row['peer']}: {row['lost']} | {row.get('page')}")
        undo = fields.get("undo")
        if undo:
            tally[f"undo={undo.split('(')[0]}"] += 1
            if undo.startswith("revertsPeer"):
                examples["undo revertsPeer"].append(f"{row['local']} x {row['peer']}: {undo}")
        for flag in ("hostDiffers", "baseWrong", "openedDiffers", "madeDiffers"):
            tally[flag] += flag in fields
        tally["firstSyncAt mismatch"] += "firstSyncAt" in fields
    print(f"  gates {name} ({len(mine)} rows): {dict(sorted(tally.items()))}")
    for key, lines in examples.items():
        for line in lines[:12]:
            print(f"    {key}: {line}")
        if len(lines) > 12:
            print(f"    {key}: ... {len(lines) - 12} more")


def main():
    path = sys.argv[1]
    composite_name = sys.argv[2] if len(sys.argv) > 2 else "pageReplayBehindLineMerge"
    proof_name = sys.argv[3] if len(sys.argv) > 3 else "pageLineMergeOnly"
    for result in results(path):
        rows = result["rows"]
        print(f"== model {result['model']} (pageS {result.get('pageS')})")
        proof(rows, proof_name)
        composite(rows, composite_name)
        gate_check(rows, composite_name)
        for name in CROSSING_STRATEGIES:
            gates(rows, name)


main()

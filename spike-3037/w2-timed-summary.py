"""Spike #3037, Way 2: timed runs (plan section 5 Q2) from the PEER_SIM_RESULT lines of a log.

Usage: command python3 w2-timed-summary.py <timed log>
Per config: per seed lost, silent, replay counts, accept latency; totals and the re-crossing rate.
"""

import json
import sys
from collections import defaultdict


def results(path):
    for line in open(path):
        at = line.find("PEER_SIM_RESULT ")
        if at >= 0:
            yield json.loads(line[at + len("PEER_SIM_RESULT "):])


def main():
    by_config = defaultdict(list)
    for result in results(sys.argv[1]):
        by_config[result["config"]].append(result)
    for config, runs in by_config.items():
        print(f"== {config} hostMerges={runs[0].get('hostMerges')} coreMerge={runs[0].get('coreMerge')} ({len(runs)} seeds)")
        total = defaultdict(int)
        latencies = []
        crossing_tasks = []
        for run in sorted(runs, key=lambda r: r["seed"]):
            replay = run.get("replay", {})
            accept = run.get("acceptLatency") or {}
            tasks = run.get("longestTaskPerCrossingMs") or {}
            print(
                f"  seed {run['seed']}: made {run['localMade']} lost {run['localLost']} "
                f"silent {len(run['invisibleLosses'])} peerLost {len(run['peerLost'])} "
                f"misplaced {run['misplaced']} crossings {run['crossings']} "
                f"replay steps {replay.get('steps')} notReplayable {replay.get('notReplayable')} "
                f"replayed {replay.get('replayedEdits')} reCross {replay.get('reCrossings')} "
                f"noticed {replay.get('noticedMarkers')} wrong {len(replay.get('wrongNotices', []))} "
                f"(host {replay.get('wrongHostNotices')}, page {replay.get('wrongPageNotices')}) "
                f"accept p50 {accept.get('p50')} p90 {accept.get("p90")} max {accept.get("max")} "
                f"taskPerCrossing p50 {tasks.get('p50')} max {tasks.get('max')} "
                f"lostCauses {run.get('lostCauses')} "
                f"syncs {run.get('syncs')} dropReasons {run.get('dropReasons')} "
                f"onRefusal {replay.get('onRefusal', False)} gate {replay.get('gate', {})}"
            )
            for key in ("localMade", "localLost", "crossings", "misplaced"):
                total[key] += run[key]
            total["silent"] += len(run["invisibleLosses"])
            total["peerLost"] += len(run["peerLost"])
            total["replayedEdits"] += replay.get("replayedEdits", 0)
            total["reCrossings"] += replay.get("reCrossings", 0)
            total["noticed"] += replay.get("noticedMarkers", 0)
            total["wrongNotices"] += len(replay.get("wrongNotices", []))
            total["wrongHost"] += replay.get("wrongHostNotices", 0)
            total["wrongPage"] += replay.get("wrongPageNotices", 0)
            for outcome, count in (replay.get("steps") or {}).items():
                total[f"step {outcome}"] += count
            for decision, count in (replay.get("gate") or {}).items():
                total[f"gate {decision}"] += count
            total["syncs dropped"] += sum((run.get("dropReasons") or {}).values())
            if accept.get("p50") is not None:
                latencies.append(accept)
            if tasks.get("max") is not None:
                crossing_tasks.append(tasks["max"])
        rate = total["reCrossings"] / total["replayedEdits"] if total["replayedEdits"] else 0
        print(f"  totals: {dict(total)}")
        print(f"  re-crossings per replayed edit: {rate:.3f}")
        if latencies:
            p50s = sorted(a["p50"] for a in latencies)
            p90s = sorted(a.get("p90", 0) for a in latencies); maxs = [a.get("max", 0) for a in latencies]
            print(f"  accept latency per seed: p50 median {p50s[len(p50s) // 2]:.0f} ms, "
                  f"p90 median {p90s[len(p90s) // 2]:.0f} ms, max over seeds {max(maxs):.0f} ms")
        if crossing_tasks:
            print(f"  longest task per crossing, max over seeds: {max(crossing_tasks):.0f} ms; "
                  f"per-seed maxima {sorted(round(t) for t in crossing_tasks)}")


main()

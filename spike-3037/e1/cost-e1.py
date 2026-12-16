"""Spike #3037 E1: MERGE_COST lines per run and variant, with each anchored variant's delta to Myers in the same run.

Usage: python3 -I cost-e1.py <file with MERGE_COST lines, runs separated by lines starting with 'run '>...
"""
import json, sys, statistics
runs = []
for path in sys.argv[1:]:
    for line in open(path):
        if line.startswith("run "): runs.append({})
        elif "MERGE_COST {" in line:
            r = json.loads(line[line.index("{"):]); runs[-1][(r["nodes"], r["variant"])] = r
for nodes in (500, 2000):
    print(f"== {nodes} nodes ({len(runs)} runs)")
    for metric in ("cleanMedianMs", "warningMedianMs", "routeMedianMs", "diffMedianMs"):
        for v in ("myers", "anchoredMerge", "anchoredMergeAndGate"):
            vals = [run[(nodes, v)].get(metric) for run in runs if (nodes, v) in run and metric in run[(nodes, v)]]
            if not vals: continue
            deltas = [run[(nodes, v)][metric] - run[(nodes, "myers")][metric] for run in runs if metric in run[(nodes, v)]]
            print(f"   {metric:16s} {v:22s} {'/'.join(map(str, vals)):40s} median {statistics.median(vals):6.1f}"
                  + ("" if v == "myers" else f"  delta per run {'/'.join(f'{d:+d}' for d in deltas)}, median {statistics.median(deltas):+.1f}"))

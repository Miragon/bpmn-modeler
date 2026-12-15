"""Per import of hidden A: B's longest frame overlapping it, and B's next stall (> 100 ms) within 800 ms after it.
Usage: python3 freeze_vs_import.py [--max-load X] results.jsonl [...]"""
import json
import statistics
import sys

args = sys.argv[1:]
max_load = 1e9
if args and args[0] == "--max-load":
    max_load = float(args[1])
    args = args[2:]
data = {}
for path in args:
    for line in open(path):
        r = json.loads(line)
        if r.get("kind") != "cadence" or not r.get("ok"):
            continue
        if max(r["loadPhase1Start"][0], r["loadPhase1End"][0]) > max_load:
            continue
        p = r["phase1"]
        t0 = p["peerStart"]
        frames = [(at - d, at, d) for at, d in p["framesB"]]
        imports = [i for i in r["importsA"] if i[1] and t0 <= i[0] < t0 + p["ms"]]
        for start, end, *_ in imports:
            over = [f for f in frames if f[0] < end and f[1] > start]
            if not over:
                continue
            main = max(over, key=lambda f: f[2])
            tail = [f for f in frames if f[2] > 100 and 0 <= f[0] - main[1] < 800]
            d = data.setdefault((r["size"], r["condition"]), {"imp": [], "frame": [], "diff": [], "tail": [], "tail_after": [], "n": 0})
            d["n"] += 1
            d["imp"].append(end - start)
            d["frame"].append(main[2])
            d["diff"].append(main[2] - (end - start))
            if tail:
                d["tail"].append(tail[0][2])
                d["tail_after"].append(tail[0][0] - main[1])

print("| size | condition | imports | import ms p50 (min–max) | B's longest frame during it ms p50 (min–max) | frame − import ms p50 | imports followed by a second stall > 100 ms | that stall ms p50 (max), starts after ms p50 |")
print("|---|---|---|---|---|---|---|---|")
for (size, cond), d in sorted(data.items(), key=lambda kv: (kv[0][0], ["import", "cadence24", "cadence46"].index(kv[0][1]) if kv[0][1] in ["import", "cadence24", "cadence46"] else 9)):
    med = lambda v: f"{statistics.median(v):.0f}" if v else "–"
    print(f"| {size} | {cond} | {d['n']} | {med(d['imp'])} ({min(d['imp']):.0f}–{max(d['imp']):.0f}) | {med(d['frame'])} ({min(d['frame']):.0f}–{max(d['frame']):.0f}) | {med(d['diff'])} | {len(d['tail'])} | {med(d['tail'])} ({max(d['tail']) if d['tail'] else 0:.0f}), {med(d['tail_after'])} |")

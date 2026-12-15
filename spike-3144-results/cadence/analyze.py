"""Spike #3144 round 2: tables from the cadence suite's results.jsonl. Usage: python3 analyze.py results.jsonl [...]"""
import json
import statistics
import sys

ORDER = ["current", "import", "cadence24", "cadence46", "postonly"]
LABEL = {
    "current": "(ii) current (owed)",
    "import": "(iii) plain import",
    "cadence24": "(iv) cadence 2 s / 4x",
    "cadence46": "(v) cadence 4 s / 6x",
    "postonly": "(vi) post-only",
}


def pct(values, q):
    if not values:
        return None
    s = sorted(values)
    return s[min(len(s) - 1, max(0, int(-(-q * len(s) // 1)) - 1))]


def episodes(frames, stall=50, join=100):
    """Freeze episodes: stalls (> stall ms) separated by less than `join` ms of normal frames merge into one."""
    out = []
    for at, delta in frames:
        if delta <= stall:
            continue
        start, end = at - delta, at
        if out and start - out[-1][1] < join:
            out[-1][1] = end
        else:
            out.append([start, end])
    return [(s, e, e - s) for s, e in out]


def window_metrics(r):
    p = r["phase1"]
    frames = p["framesB"]
    deltas = [d for _, d in frames]
    total = sum(deltas) / 1000
    minutes = total / 60
    stuck = sum(d for d in deltas if d > 50) / 1000
    over200 = [(at - d, at) for at, d in frames if d > 200]
    over1000 = [x for x in over200 if x[1] - x[0] > 1000]
    gaps = [over200[i + 1][0] - over200[i][1] for i in range(len(over200) - 1)]
    eps = episodes(frames)
    # An import's freeze and its ~200 ms tail ~330 ms later form one burst; the gap between bursts is
    # how long B stays responsive in one piece.
    bursts = episodes(frames, stall=200, join=600)
    burst_gaps = [bursts[i + 1][0] - bursts[i][1] for i in range(len(bursts) - 1)]
    # The tail: a 150-300 ms frame that starts within 600 ms after a frame over 900 ms ended.
    big = [(at - d, at) for at, d in frames if d > 900]
    tails = [d for at, d in frames if 150 < d <= 400 and any(0 < at - d - e < 600 for _, e in big)]
    t0, t1 = p["peerStart"], p["peerStart"] + p["ms"]
    imports = [i for i in r["importsA"] if i[1] is not None and t0 <= i[0] < t1]
    durations = [i[1] - i[0] for i in imports]
    import_gaps = [imports[k + 1][0] - imports[k][1] for k in range(len(imports) - 1)]
    busy = sum(durations) / 1000
    # Freezes > 200 ms of B that overlap an import of A.
    overlap = sum(1 for s, e in over200 if any(i[0] < e and i[1] > s for i in imports))
    recv = r["messages"]["received"]
    return {
        "size": r["size"],
        "condition": r["condition"],
        "run": r["run"],
        "startedAt": r["startedAt"][11:19],
        "fps": len(deltas) / total if total else 0,
        "stuck_per_min": stuck / minutes,
        "longest": max(deltas),
        "p99": pct(deltas, 0.99),
        "f200_per_min": len(over200) / minutes,
        "f1000_per_min": len(over1000) / minutes,
        "gap_p50": statistics.median(gaps) if gaps else None,
        "gap_min": min(gaps) if gaps else None,
        "ep_longest": max((e[2] for e in eps), default=0),
        "bursts_per_min": len(bursts) / minutes,
        "burst_gap_p50": statistics.median(burst_gaps) if burst_gaps else None,
        "burst_gap_min": min(burst_gaps) if burst_gaps else None,
        "tails": len(tails),
        "tail_p50": statistics.median(tails) if tails else None,
        "overlap": overlap,
        "n200": len(over200),
        "imports_per_min": len(imports) / (p["ms"] / 60000),
        "import_p50": pct(durations, 0.5),
        "import_p95": pct(durations, 0.95),
        "import_max": max(durations) if durations else None,
        "import_gap_p50": statistics.median(import_gaps) if import_gaps else None,
        "busy_per_min": busy / (p["ms"] / 60000),
        "lag_edits": p["lagAtStop"]["edits"],
        "lag_ms": p["lagAtStop"].get("ms"),
        "current_after_stop": p.get("currentAfterStopMs"),
        "show_settled": r["showAfterSettle"].get("ms"),
        "show_running": r["showWhileRunning"].get("ms"),
        "show_running_imports": r["showWhileRunning"].get("imports"),
        "show_running_inflight": r["showWhileRunning"].get("inFlightAtShow"),
        "show_stop": r["showRightAfterStop"].get("ms"),
        "show_stop_imports": r["showRightAfterStop"].get("imports"),
        "show_stop_inflight": r["showRightAfterStop"].get("inFlightAtShow"),
        "cpu_core": (p.get("webviewCpuPercent") or 0) * 12,
        "exthost_core": sum(p.get("extensionHostCpu") or [0]) * 12,
        "rss_mb": (p.get("webviewWorkingSetKb") or 0) / 1024,
        "peak_mb": (p.get("webviewPeakKb") or 0) / 1024,
        "received": len(recv),
        "hidden_marked": sum(1 for x in recv if x[3]),
        "edits": p["edits"],
        "equal": r["messages"]["modelEqualsDocument"],
        "load_before": r["loadBefore"][0],
        "load_p1": r.get("loadPhase1End", [None])[0],
        "load_p1_start": r.get("loadPhase1Start", [None])[0],
        "session": r["_file"].split("/")[-1].split(".")[0],
        "load_after": r.get("loadAfter", [None])[0],
        "versions": r.get("versions"),
    }


def f(v, digits=0):
    if v is None:
        return "–"
    if isinstance(v, bool):
        return "yes" if v else "no"
    return f"{v:.{digits}f}"


def rng(rows, key, digits=0):
    vals = [r[key] for r in rows if r[key] is not None]
    if not vals:
        return "–"
    lo, hi = min(vals), max(vals)
    return f(lo, digits) if f(lo, digits) == f(hi, digits) else f"{f(lo, digits)}–{f(hi, digits)}"


def main(args):
    max_load = None
    if args and args[0] == "--max-load":
        max_load = float(args[1])
        args = args[2:]
    paths = args
    rows, warm, failed = [], [], []
    for path in paths:
        for line in open(path):
            r = json.loads(line)
            r["_file"] = path
            if not r.get("ok"):
                failed.append(r)
                continue
            if r["kind"] == "warm":
                warm.append(r)
            else:
                rows.append(window_metrics(r))
    print(f"windows: {len(rows)} cadence, {len(warm)} warm, failed: {len(failed)}")
    for r in failed:
        print(f"- failed: {r.get('kind')} {r.get('size')} {r.get('condition')} run {r.get('run')}: {r.get('error', '')[:300]}")
    versions = {json.dumps(r["versions"]) for r in rows}
    print(f"versions: {versions}")
    for r in rows:
        r["quiet"] = max(r["load_p1_start"] or 0, r["load_p1"] or 0) <= (max_load or 1e9)
    if max_load is not None:
        print(f"aggregate tables: only windows whose 1-min load average at the start and end of phase 1 was <= {max_load} "
              f"({sum(r['quiet'] for r in rows)} of {len(rows)}); the per-window table lists all")
    groups = {}
    for r in rows:
        if not r["quiet"]:
            continue
        groups.setdefault((r["size"], r["condition"]), []).append(r)

    print("\n### B, the visible tab, while its canvas scrolls (ranges over windows)\n")
    print("| size | condition | windows | fps | stuck s/min (frames > 50 ms) | longest frame ms | longest freeze episode ms | p99 frame ms | freezes > 200 ms /min | freezes > 1 s /min | freeze bursts /min | responsive gap between bursts p50 (min) ms | load avg 1 min before → after |")
    print("|---|---|---|---|---|---|---|---|---|---|---|---|---|")
    for size in (500, 1000, 2000):
        for c in ORDER:
            g = groups.get((size, c))
            if not g:
                continue
            print(f"| {size} | {LABEL[c]} | {len(g)} | {rng(g,'fps',1)} | {rng(g,'stuck_per_min',1)} | {rng(g,'longest')} | {rng(g,'ep_longest')} | {rng(g,'p99')} | {rng(g,'f200_per_min',1)} | {rng(g,'f1000_per_min',1)} | {rng(g,'bursts_per_min',1)} | {rng(g,'burst_gap_p50')} ({rng(g,'burst_gap_min')}) | {rng(g,'load_before',1)} → {rng(g,'load_after',1)} |")

    print("\n### A, the hidden page (ranges over windows)\n")
    print("| size | condition | imports /min | import p50 / p95 / max ms | gap between imports p50 ms | importing s/min | lag at stream stop: edits, ms | current after stop ms | webview renderer CPU, % of a core | extension host CPU, % of a core | renderer RSS at end / peak MB |")
    print("|---|---|---|---|---|---|---|---|---|---|---|")
    for size in (500, 1000, 2000):
        for c in ORDER:
            g = groups.get((size, c))
            if not g:
                continue
            print(f"| {size} | {LABEL[c]} | {rng(g,'imports_per_min',1)} | {rng(g,'import_p50')} / {rng(g,'import_p95')} / {rng(g,'import_max')} | {rng(g,'import_gap_p50')} | {rng(g,'busy_per_min',1)} | {rng(g,'lag_edits')}, {rng(g,'lag_ms')} | {rng(g,'current_after_stop')} | {rng(g,'cpu_core')} | {rng(g,'exthost_core')} | {rng(g,'rss_mb')} / {rng(g,'peak_mb')} |")

    print("\n### Time to current after show (ranges over windows)\n")
    print("| size | condition | show after the stream stopped and settled ms | show while the stream runs ms (imports, in flight at show) | show 0 s after the stream stops ms (imports, in flight) |")
    print("|---|---|---|---|---|")
    for size in (500, 1000, 2000):
        for c in ORDER:
            g = groups.get((size, c))
            if not g:
                continue
            inflight_run = sum(1 for r in g if r["show_running_inflight"])
            inflight_stop = sum(1 for r in g if r["show_stop_inflight"])
            print(f"| {size} | {LABEL[c]} | {rng(g,'show_settled')} | {rng(g,'show_running')} ({rng(g,'show_running_imports')}, {inflight_run}/{len(g)}) | {rng(g,'show_stop')} ({rng(g,'show_stop_imports')}, {inflight_stop}/{len(g)}) |")

    print("\n### Per window\n")
    print("| size | condition | session, run | start UTC | load before / P1 start / P1 end / after | in aggregate | fps | stuck s/min | longest ms | episode ms | p99 ms | >200 /min | >1 s /min | burst gap p50 / min ms | freezes >200 on an import | tails after >900 ms (p50 ms) | imports /min | import p50/max ms | lag edits, ms | current after stop ms | show settled / running / at stop ms | received (hidden-marked) | equal at end | CPU % core |")
    print("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|")
    for r in sorted(rows, key=lambda r: (r["size"], ORDER.index(r["condition"]), r["run"])):
        print(
            f"| {r['size']} | {r['condition']} | {r['session']}, {r['run']} | {r['startedAt']} | {f(r['load_before'],1)} / {f(r['load_p1_start'],1)} / {f(r['load_p1'],1)} / {f(r['load_after'],1)} | {f(r['quiet'])} | {f(r['fps'],1)} | {f(r['stuck_per_min'],1)} | {f(r['longest'])} | {f(r['ep_longest'])} | {f(r['p99'])} | {f(r['f200_per_min'],1)} | {f(r['f1000_per_min'],1)} | {f(r['burst_gap_p50'])} / {f(r['burst_gap_min'])} | {r['overlap']}/{r['n200']} | {r['tails']} ({f(r['tail_p50'])}) | {f(r['imports_per_min'],1)} | {f(r['import_p50'])}/{f(r['import_max'])} | {r['lag_edits']}, {f(r['lag_ms'])} | {f(r['current_after_stop'])} | {f(r['show_settled'])} / {f(r['show_running'])} / {f(r['show_stop'])} | {r['received']} ({r['hidden_marked']}) | {f(r['equal'])} | {f(r['cpu_core'])} |"
        )

    if warm:
        print("\n### Warm boot proxy: a second diagram opened in a window whose BPMN renderer runs (B open)\n")
        print("| size | trials | open → first import starts ms | first import ms | open → first import ends ms (each) | p50 |")
        print("|---|---|---|---|---|---|")
        for size in (500, 1000, 2000):
            t = [x for w in warm for x in w["trials"] if x["size"] == size]
            if not t:
                continue
            ends = [x["untilFirstImportEndMs"] for x in t]
            print(f"| {size} | {len(t)} | {min(x['untilImportStartMs'] for x in t)}–{max(x['untilImportStartMs'] for x in t)} | {min(x['importMs'] for x in t)}–{max(x['importMs'] for x in t)} | {', '.join(str(e) for e in ends)} | {statistics.median(ends):.0f} |")
        for w in warm:
            print(f"\n- warm window {w['window']} ({w['startedAt'][11:19]}): cold open of B (500) {w['coldOpenBms']} ms; load before {w['loadBefore']}, after {w.get('loadAfter')}; trials " + "; ".join(f"{x['size']}#{x['trial']} load {x['load'][0]}: {x['untilFirstImportEndMs']} ms" for x in w["trials"]))


if __name__ == "__main__":
    main(sys.argv[1:])

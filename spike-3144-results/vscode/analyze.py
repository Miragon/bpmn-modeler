#!/usr/bin/env python3
"""Turns the spike's results.jsonl into markdown tables (stdout)."""
import json
import statistics
import sys

rows = [json.loads(line) for line in open(sys.argv[1])]
short = [r for r in rows if not r["long"]]
long_runs = [r for r in rows if r["long"]]
failed = [r for r in rows if not r.get("ok")]


def fmt(v, digits=0):
    if v is None:
        return "-"
    if isinstance(v, float):
        return f"{v:.{digits}f}"
    return str(v)


def webview_pid(r):
    return next(f["pid"] for f in r["frameProcesses"] if f["role"] == "B")


def cpu_of(cpus, pid):
    return next((c for c in cpus if c["pid"] == pid), None)


print(f"windows: {len(rows)}, failed: {len(failed)}")
for r in failed:
    print(f"FAILED {r['size']} {r['env']} run {r['run']} long={r['long']}: {r.get('error','')[:400]}")
print()

print("## Setup")
print()
print("| size | env | run | open A ms | open B ms | A, B pid | workbench pid | A hidden: iframe style |")
print("|---|---|---|---|---|---|---|---|")
for r in rows:
    fp = {f["role"]: f["pid"] for f in r["frameProcesses"]}
    print(
        f"| {r['size']} | {r['env']} | {r['run']}{' long' if r['long'] else ''} | {r['setup']['openAms']} | {r['setup']['openBms']} "
        f"| {fp.get('A')}, {fp.get('B')} | {fp.get('top')} | {r['setup']['hiddenStyle'][0].split(' ', 1)[1]} |"
    )
print()

print("## B frame times (rAF deltas in B's page while B's canvas scrolls), per window")
print()
print("| size | condition | run | frames | fps | p50 ms | p95 ms | p99 ms | max ms | >50 ms | >250 ms | stuck s / total s | workbench max ms |")
print("|---|---|---|---|---|---|---|---|---|---|---|---|---|")
for size in (500, 2000):
    for label, pick in (
        ("(i) no peer, window w/o env", lambda r: ("baseline", r["env"] == "current")),
        ("(i) no peer, window w/ env", lambda r: ("baseline", r["env"] == "import")),
        ("(ii) peer, current", lambda r: ("peer", r["env"] == "current")),
        ("(iii) peer, import", lambda r: ("peer", r["env"] == "import")),
    ):
        for r in sorted(short, key=lambda r: r["run"]):
            if r["size"] != size or not r.get("ok"):
                continue
            phase, ok = pick(r)
            if not ok:
                continue
            f = r[phase]["framesB"]
            t = r[phase]["framesTop"]
            fps = f["n"] / (f["totalMs"] / 1000) if f.get("totalMs") else None
            print(
                f"| {size} | {label} | {r['run']} | {f['n']} | {fmt(fps, 1)} | {f['p50']} | {f['p95']} | {f['p99']} | {f['max']} "
                f"| {f['over50']} | {f['over250']} | {f['stuckMs']/1000:.1f} / {f['totalMs']/1000:.1f} | {t['max']} |"
            )
print()

print("## Imports in hidden A during the peer (condition iii), per window")
print()
print("| size | run | edits | imports | imports/min | duration p50/p95/max ms | latency edit->import end p50/p95/max ms | gap p50 ms | busy % | settled after stop ms |")
print("|---|---|---|---|---|---|---|---|---|---|")
for size in (500, 2000):
    for r in sorted(short, key=lambda r: r["run"]):
        if r["size"] != size or r["env"] != "import" or not r.get("ok"):
            continue
        p = r["peer"]
        i = p["importsA"]
        d, l, g = i["durationMs"], i["latencyMs"], i["gapBetweenImportsMs"]
        busy = d.get("mean", 0) * d["n"] / p["ms"] * 100
        print(
            f"| {size} | {r['run']} | {p['edits']} | {i['count']} | {i['count'] / (p['ms'] / 60000):.1f} "
            f"| {d.get('p50')}/{d.get('p95')}/{d.get('max')} | {l.get('p50')}/{l.get('p95')}/{l.get('max')} | {g.get('p50')} "
            f"| {busy:.0f} | {r['messages'].get('settledAfterPeerMs')} |"
        )
print()

print("## Item 3: messages the core posted to hidden A vs what A took and processed (peer phase)")
print()
print("| size | env | run | long | peer edits | core: sent / owed | page: message events | page: received (receipts) | imports | model == document after stop | rendered label | doc token | on show: imports, label after ms |")
print("|---|---|---|---|---|---|---|---|---|---|---|---|---|")
for r in sorted(rows, key=lambda r: (r["size"], r["env"], r["long"], r["run"])):
    if not r.get("ok"):
        continue
    m = r["messages"]
    h = m["hostRendersDuringPeer"]
    s = r.get("shown", {})
    print(
        f"| {r['size']} | {r['env']} | {r['run']} | {'y' if r['long'] else ''} | {r['peer']['edits']} | {h['sent']} / {h['owed']} "
        f"| {sum(m['pageMessageEventsDuringPeer'].values())} | {m['pageReceivedDuringPeer']} {m['pageReceiptsDuringPeer']} "
        f"| {m['pageImportsDuringPeerAndSettle']} | {m['modelEqualsDocument']} | {m['renderedLabel']} | {m['documentToken']} "
        f"| {s.get('importsAfterShow')}, {s.get('labelShownAfterMs')} (import ms {s.get('importMs')}) |"
    )
print()

print("## CPU of the shared webview renderer and the extension host over the peer phase")
print()
print("Electron `percentCPUUsage` since the call right before the peer started (Electron divides by the 12 logical cores).")
print()
print("| size | env | run | webview renderer % | x12 = % of one core | extension host % | workbench renderer % |")
print("|---|---|---|---|---|---|---|")
for r in sorted(short, key=lambda r: (r["size"], r["env"], r["run"])):
    if not r.get("ok"):
        continue
    cpus = r["peer"]["cpu"]
    wv = cpu_of(cpus, webview_pid(r))
    metrics = r["processesAtStart"]["metrics"]
    ext = next((m for m in metrics if m.get("name", "") and m["name"].startswith("extensionHost")), None)
    top = next(f["pid"] for f in r["frameProcesses"] if f["role"] == "top")
    exth = cpu_of(cpus, ext["pid"]) if ext else None
    tp = cpu_of(cpus, top)
    print(
        f"| {r['size']} | {r['env']} | {r['run']} | {wv['cpu']:.2f} | {wv['cpu']*12:.0f} | {exth['cpu']:.2f} | {tp['cpu']:.2f} |"
    )
print()

print("## Memory of the shared webview renderer (A and B in it)")
print()
print("| size | env | run | RSS at start MB | RSS end of peer MB | peak MB | JS heap end before GC MB | JS heap after GC MB | Blink (embedder) after GC MB | DOM nodes |")
print("|---|---|---|---|---|---|---|---|---|---|")
for r in sorted(short, key=lambda r: (r["size"], r["env"], r["run"])):
    if not r.get("ok"):
        continue
    pid = webview_pid(r)
    start = next(m for m in r["processesAtStart"]["metrics"] if m["pid"] == pid)
    end = next(m for m in r["memoryAtEnd"]["processes"] if m["pid"] == pid)
    h = r["memoryAtEnd"]["webviewHeap"]
    print(
        f"| {r['size']} | {r['env']} | {r['run']} | {start['workingSetKb']/1024:.0f} | {end['workingSetKb']/1024:.0f} | {end['peakKb']/1024:.0f} "
        f"| {h['before']['usedSize']/1e6:.0f} | {h['afterGc']['usedSize']/1e6:.0f} | {h['afterGc']['embedderHeapUsedSize']/1e6:.0f} | {h['metrics']['Nodes']:.0f} |"
    )
print()

print("## What A's page costs: the webview renderer with A open vs after A closed (A shown, after GC)")
print()
print("| size | env | run | RSS with A MB | RSS 3 s / 8 s after close MB | JS heap with/without A MB | Blink heap with/without A MB | DOM nodes with/without A |")
print("|---|---|---|---|---|---|---|---|")
for r in sorted(rows, key=lambda r: (r["size"], r["env"], r["long"], r["run"])):
    c = r.get("pageACost")
    if not c:
        continue
    w, wo, wol = c["withA"], c["withoutA"], c["withoutALater"]
    print(
        f"| {r['size']} | {r['env']} | {r['run']}{' long' if r['long'] else ''} | {w['rendererKb']/1024:.0f} | {wo['rendererKb']/1024:.0f} / {wol['rendererKb']/1024:.0f} "
        f"| {w['heap']['afterGc']['usedSize']/1e6:.0f} / {wol['heap']['afterGc']['usedSize']/1e6:.0f} "
        f"| {w['heap']['afterGc']['embedderHeapUsedSize']/1e6:.0f} / {wol['heap']['afterGc']['embedderHeapUsedSize']/1e6:.0f} "
        f"| {w['heap']['metrics']['Nodes']:.0f} / {wol['heap']['metrics']['Nodes']:.0f} |"
    )
print()

print("## Long runs (condition iii, B idle, A hidden for the whole run): per minute")
print()
for r in long_runs:
    if not r.get("ok"):
        continue
    print(f"### {r['size']} nodes, window {'HIDDEN' if r.get('hiddenWindow') else 'shown'}, peer {r['peer']['ms']/1000:.0f} s, {r['peer']['edits']} edits, started {r['startedAt']}")
    if r.get('windowHidden'):
        print()
        print(f"window hidden: {r['windowHidden']}")
    print()
    print("| minute | imports | duration p50/p95/max ms | latency p50/p95/max ms | gap p50/max ms | A 1 s interval: ticks, gap p50/max ms | A rAF frames | B frames p50/p95/max ms | B stuck s | webview renderer % (x12) | visibility A/top | JS heap after GC MB |")
    print("|---|---|---|---|---|---|---|---|---|---|---|---|")
    pid = webview_pid(r)
    for imp, minute in zip(r["importsPerMinute"], r["peer"]["minutes"]):
        d, l, g = imp["durationMs"], imp["latencyMs"], imp["gapBetweenImportsMs"]
        t = minute["tickGapA"]
        b = minute["framesB"]
        wv = cpu_of(minute["cpu"], pid)
        print(
            f"| {imp['minute']} | {imp['count']} | {d.get('p50')}/{d.get('p95')}/{d.get('max')} | {l.get('p50')}/{l.get('p95')}/{l.get('max')} "
            f"| {g.get('p50')}/{g.get('max')} | {minute['ticksA']}, {t.get('p50')}/{t.get('max')} | {minute['framesA']} "
            f"| {b.get('p50')}/{b.get('p95')}/{b.get('max')} | {b.get('stuckMs',0)/1000:.1f} | {wv['cpu']:.2f} ({wv['cpu']*12:.0f}) | {minute.get('visibilityA','-')}/{minute.get('visibilityTop','-')} | {minute.get('heapAfterGcMb','-')} |"
        )
    print()

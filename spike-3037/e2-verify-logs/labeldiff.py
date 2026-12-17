"""E2 verify: label bounds of the dumped Way 4 cases (base, ours, theirs, merged, oracle) for an element.
Usage: python3 -I labeldiff.py <log> [index ...]  (no index: every dumped element-path case with an off label,
printing the largest deviation from the oracle)"""

import json
import re
import sys

LABEL = re.compile(r'<bpmndi:BPMNShape id="([^"]+)_di"[^>]*>(?:(?!</bpmndi:BPMNShape>).)*?<bpmndi:BPMNLabel>\s*<dc:Bounds x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)"', re.S)
SHAPE = re.compile(r'<bpmndi:BPMNShape id="([^"]+)_di"[^>]*>\s*<dc:Bounds x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)"', re.S)


def boxes(xml, rx):
    return {m.group(1): tuple(float(v) for v in m.groups()[1:]) for m in rx.finditer(xml or "")}


def rows(path):
    for line in open(path):
        at = line.find("WAY4_FUZZ_RESULT ")
        if at >= 0:
            yield json.loads(line[at + len("WAY4_FUZZ_RESULT "):])


wanted = {int(a) for a in sys.argv[2:]}
for r in rows(sys.argv[1]):
    if "texts" not in r or r["path"] != "element":
        continue
    if wanted and r["index"] not in wanted:
        continue
    lw = (r.get("verify") or {}).get("labelsWay4") or {}
    ids = lw.get("offOracle") or []
    if not wanted and not ids:
        continue
    t = r["texts"]
    lab = {k: boxes(t.get(k), LABEL) for k in ("base", "ours", "theirs", "merged", "oracle")}
    shp = {k: boxes(t.get(k), SHAPE) for k in ("base", "ours", "theirs", "merged", "oracle")}
    for i in ids or sorted(set(lab["merged"])):
        m, o = lab["merged"].get(i), lab["oracle"].get(i)
        dev = max(abs(a - b) for a, b in zip(m, o)) if m and o else None
        print(f"{r['index']} {r['local']} x {r['peer']} ({r['relation']}) {i}: max dev {dev}")
        for k in ("base", "ours", "theirs", "merged", "oracle"):
            print(f"    {k:7} label {lab[k].get(i)} shape {shp[k].get(i)}")

"""Spike #3037 E1: judges our merge's results on the twin fuzz as fuzz.py judges a tool's.

Usage: python3 -I twin-fuzz-eval.py <cases.json> <results.jsonl>

A merged text is WRONG when an element only one side changed is not as that side made it, one neither changed is
not as the document has it, or the set of ids differs from the base's (fuzz.py's rule; an element both changed is
not judged). In `di` mode each element is read with its BPMNShape, so a DI change in the wrong shape is WRONG too.
`alreadyMerged` is judged as the document's text. Gate columns: the core gate (BpmnCrossingEditRules, moddle parse)
reading the texts with Myers or anchored; `admitted` means the merged text would be written.
"""
import json, sys, collections
import xml.etree.ElementTree as ET


def items(el):
    return (el.tag, sorted(el.attrib.items()), [(c.tag, sorted(c.attrib.items()), (c.text or "").strip()) for c in el.iter() if c is not el])


def parse(text):
    try: root = ET.fromstring(text)
    except ET.ParseError: return {"__unparsable__": True}
    out = {}
    for top in root:
        if top.tag.endswith("}process"):
            for el in top: out.setdefault(el.get("id"), []).append(items(el))
        elif top.tag.endswith("}BPMNDiagram"):
            for plane in top:
                for el in plane: out.setdefault(el.get("bpmnElement"), []).append(items(el))
    return out


def judge(case, text):
    pb, pt, po, pm = parse(case["base"]), parse(case["theirs"]), parse(case["ours"]), parse(text)
    co, ct = set(case["co"]), set(case["ct"])
    for e in pb:
        if e in co and e in ct: continue
        if pm.get(e) != (po[e] if e in co else pt[e]): return "WRONG"
    return "ok" if set(pm) == set(pb) else "WRONG"


cases = {c["seed"]: c for c in json.load(open(sys.argv[1]))["cases"]}
verdict = {}
for line in open(sys.argv[2]):
    r = json.loads(line)
    case = cases[r["seed"]]
    if r["kind"] in ("sameLines", "lineBound"):
        v = dict(result="conflict", why=r["kind"])
    else:
        v = dict(result=judge(case, r["text"] if r["kind"] == "merged" else case["theirs"]), why=r["kind"],
                 gateMyers=r.get("gateMyers", "admitted"), gateAnchored=r.get("gateAnchored", "admitted"))
    verdict[(r["seed"], r["alignment"])] = v

for alignment in ("myers", "anchored"):
    t = collections.Counter()
    for seed in cases:
        v = verdict[(seed, alignment)]
        t[v["result"]] += 1
        if v["result"] == "conflict": t[f"conflict:{v['why']}"] += 1
        if v["result"] in ("ok", "WRONG"):
            for gate in ("gateMyers", "gateAnchored"):
                t[f"{v['result']} {gate}={'admitted' if v[gate] == 'admitted' else 'refused'}"] += 1
                if v[gate] != "admitted": t[f"{v['result']} {gate} refused as {v[gate]}"] += 1
    print(f"== merge {alignment}: " + ", ".join(f"{k} {t[k]}" for k in sorted(t)))

m = lambda s: verdict[(s, "myers")]["result"]
a = lambda s: verdict[(s, "anchored")]["result"]
trans = collections.Counter((m(s), a(s)) for s in cases)
print("== myers -> anchored per seed:", dict(sorted(trans.items())))
new_wrong = [s for s in cases if a(s) == "WRONG" and m(s) != "WRONG"]
print(f"== WRONG under anchored where Myers was not: {len(new_wrong)} seeds {new_wrong[:20]}")
for gate in ("gateMyers", "gateAnchored"):
    adm = [s for s in new_wrong if verdict[(s, "anchored")][gate] == "admitted"]
    print(f"   of those admitted by {gate}: {len(adm)} {adm[:20]}")
for gate in ("gateMyers", "gateAnchored"):
    adm = [s for s in cases if a(s) == "WRONG" and verdict[(s, "anchored")][gate] == "admitted"]
    print(f"== anchored WRONG admitted by {gate}: {len(adm)} {adm[:20]}")
adm = [s for s in cases if m(s) == "WRONG" and verdict[(s, "myers")]["gateMyers"] == "admitted"]
print(f"== Myers WRONG admitted by gateMyers (today): {len(adm)} {adm[:20]}")

"""Spike #3037 E1: the twin fuzz of the lever study (levers/oss-merge-scripts/fuzz.py), as cases for our line merge.

Usage: python3 -I twin-fuzz-gen.py <N> <plain|di> <out.json> [--git]

`plain` draws exactly what fuzz.py draws (same seeds, sizes 3/4/6 from Random(seed * 7), same edit kinds and
order of random calls) and writes each text as fuzz.py does, wrapped in a definitions element so the core's
gate can parse it; the wrapper lines are unique and unchanged on every side. `di` adds a BPMNShape per task in a
plane, and the edit kinds `move` (shape bounds shifted by -150/+150/+40 in x, 0/120 in y, so a moved shape's
bounds line can repeat a neighbour's); `type` and `undoDelete` move the DI block to the end too, as bpmn-js
re-creates a replaced shape's DI. Each case carries the element ids each side changed (`co`, `ct`).
With --git, git merge-file's Myers and patience run on fuzz.py's own bare text and on the wrapped text, as a
check that the draws are fuzz.py's (lever study: Myers 332 and patience 28 WRONG of 3000).
"""
import json, random, subprocess, sys, tempfile, collections

HEAD = ['<?xml version="1.0" encoding="UTF-8"?>',
        '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" '
        'xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" '
        'xmlns:camunda="http://camunda.org/schema/1.0/bpmn" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">',
        '  <bpmn:process id="P" isExecutable="true">']


def block(el):  # fuzz.py's block, verbatim
    t = el["type"]
    L = [f'    <bpmn:{t} id="{el["id"]}" name="{el["name"]}" camunda:type="external" camunda:topic="{el["topic"]}">']
    if el["doc"]: L.append(f'      <bpmn:documentation>{el["doc"]}</bpmn:documentation>')
    L += ['      <bpmn:extensionElements>', '        <camunda:properties>']
    for n, v in el["props"]: L.append(f'          <camunda:property name="{n}" value="{v}" />')
    L += ['        </camunda:properties>', '      </bpmn:extensionElements>', f'    </bpmn:{t}>']
    return L


def shape(el):
    x, y = el["at"]
    return [f'      <bpmndi:BPMNShape id="{el["id"]}_di" bpmnElement="{el["id"]}">',
            f'        <dc:Bounds x="{x}" y="{y}" width="100" height="80" />',
            '      </bpmndi:BPMNShape>']


def bare(els):  # fuzz.py's text, verbatim
    return "\n".join(['<bpmn:process xmlns:bpmn="http://b" xmlns:camunda="http://c" id="P">'] + [l for e in els for l in block(e)] + ['</bpmn:process>']) + "\n"


def wrapped(els, di_order=None):
    L = HEAD + [l for e in els for l in block(e)] + ['  </bpmn:process>']
    if di_order is not None:
        L += ['  <bpmndi:BPMNDiagram id="Diagram_1">', '    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="P">']
        L += [l for e in di_order for l in shape(e)]
        L += ['    </bpmndi:BPMNPlane>', '  </bpmndi:BPMNDiagram>']
    return "\n".join(L + ['</bpmn:definitions>']) + "\n"


def clone(els): return [dict(e, props=list(e["props"])) for e in els]


def edit(els, rng, k):  # fuzz.py's edit, verbatim
    els = clone(els); changed = set()
    for _ in range(k):
        i = rng.randrange(len(els)); e = els[i]; op = rng.choice(["prop", "addprop", "doc", "type", "undoDelete", "topic"])
        if op == "prop": e["props"][0] = (e["props"][0][0], rng.choice(["sms", "fax", "push", "letter"]))
        elif op == "addprop": e["props"].append(("retries", str(rng.randrange(1, 5))))
        elif op == "doc": e["doc"] = rng.choice(["Check first", "Note", "Ask legal"])
        elif op == "topic": e["topic"] = rng.choice(["send-sms", "notify"])
        elif op == "type": e["type"] = "sendTask" if e["type"] == "serviceTask" else "serviceTask"; els.append(els.pop(i))
        elif op == "undoDelete": els.append(els.pop(i))
        if op not in ("undoDelete",): changed.add(e["id"])
    return els, changed


def edit_di(state, rng, k):
    """fuzz.py's kinds plus `move`; the DI order follows a replace or an undone delete to the end."""
    els, order = clone(state[0]), [e["id"] for e in state[1]]
    changed = set()
    for _ in range(k):
        i = rng.randrange(len(els)); e = els[i]
        op = rng.choice(["prop", "addprop", "doc", "type", "undoDelete", "topic", "move"])
        if op == "prop": e["props"][0] = (e["props"][0][0], rng.choice(["sms", "fax", "push", "letter"]))
        elif op == "addprop": e["props"].append(("retries", str(rng.randrange(1, 5))))
        elif op == "doc": e["doc"] = rng.choice(["Check first", "Note", "Ask legal"])
        elif op == "topic": e["topic"] = rng.choice(["send-sms", "notify"])
        elif op == "move":
            x, y = e["at"]; e["at"] = (x + rng.choice([-150, 150, 40]), y + rng.choice([0, 120]))
        if op in ("type", "undoDelete"):
            if op == "type": e["type"] = "sendTask" if e["type"] == "serviceTask" else "serviceTask"
            els.append(els.pop(i)); order.remove(e["id"]); order.append(e["id"])
        if op != "undoDelete": changed.add(e["id"])
    by_id = {e["id"]: e for e in els}
    return (els, [by_id[i] for i in order]), changed


def parse(t):  # fuzz.py's parse, verbatim
    import xml.etree.ElementTree as ET
    try: root = ET.fromstring(t)
    except ET.ParseError: return {"__unparsable__": True}
    out = {}
    for el in root:
        out.setdefault(el.get("id"), []).append((el.tag, sorted(el.attrib.items()), [(c.tag, sorted(c.attrib.items()), (c.text or "").strip()) for c in el.iter() if c is not el]))
    return out


def git_verdict(tb, tt, to, co, ct, alg, unwrap):
    with tempfile.TemporaryDirectory() as tmp:
        for f, c in (("b", tb), ("t", tt), ("o", to)): open(f"{tmp}/{f}", "w").write(c)
        r = subprocess.run(["git", "merge-file", "-p", f"--diff-algorithm={alg}", f"{tmp}/o", f"{tmp}/b", f"{tmp}/t"], capture_output=True, text=True)
    if r.returncode != 0: return "conflict"
    pb, pt, po, pm = (parse(unwrap(x)) for x in (tb, tt, to, r.stdout))
    ok = True
    for e in pb:
        if e in co and e in ct: continue
        exp = po[e] if e in co else pt[e]
        if pm.get(e) != exp: ok = False
    if set(pm) != set(pb): ok = False
    return "ok" if ok else "WRONG"


def process_of(text):
    """The wrapped text's process element as a standalone text, for fuzz.py's parse."""
    import xml.etree.ElementTree as ET
    try: root = ET.fromstring(text)
    except ET.ParseError: return "<"
    for el in root:
        if el.tag.endswith("}process"): return ET.tostring(el, encoding="unicode")
    return "<"


def main():
    n, mode, out = int(sys.argv[1]), sys.argv[2], sys.argv[3]
    with_git = "--git" in sys.argv
    cases, tally = [], collections.defaultdict(collections.Counter)
    for seed in range(n):
        size = random.Random(seed * 7).choice([3, 4, 6])
        rng = random.Random(seed)
        base = [dict(id=f"T{i}", name=f"Send mail {i}", type="serviceTask", topic="send-mail", doc=None,
                     props=[("channel", "mail")], at=(160 + 150 * (i % 3), 80 + 120 * (i // 3))) for i in range(size)]
        if mode == "plain":
            theirs, ct = edit(base, rng, rng.randint(1, 3)); ours, co = edit(base, rng, rng.randint(1, 2))
            tb, tt, to = wrapped(base), wrapped(theirs), wrapped(ours)
            if with_git:
                bb, bt, bo = bare(base), bare(theirs), bare(ours)
                for alg in ("myers", "patience"):
                    tally[f"git {alg} bare"][git_verdict(bb, bt, bo, co, ct, alg, lambda x: x)] += 1
                    tally[f"git {alg} wrapped"][git_verdict(tb, tt, to, co, ct, alg, process_of)] += 1
        else:
            theirs, ct = edit_di((base, base), rng, rng.randint(1, 3)); ours, co = edit_di((base, base), rng, rng.randint(1, 2))
            tb, tt, to = wrapped(base, base), wrapped(*theirs), wrapped(*ours)
        cases.append(dict(seed=seed, size=size, base=tb, theirs=tt, ours=to, co=sorted(co), ct=sorted(ct)))
    json.dump(dict(mode=mode, cases=cases), open(out, "w"))
    for k, v in tally.items(): print(k, dict(v))
    print(f"{len(cases)} cases, mode {mode} -> {out}")


main()

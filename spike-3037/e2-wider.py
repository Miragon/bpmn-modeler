"""The composite's wider set: events, gateways, flows; D kinds plus label move x rename/documentation/attribute and documentation x move."""
import json, sys
D = [{"rename","documentation"},{"rename","attribute"},{"rename","move"},{"labelMove","move"},{"label","waypoint"},{"extension","rename"},{"extensionItem","rename"}]
EXTRA = [{"labelMove","rename"},{"labelMove","documentation"},{"labelMove","attribute"},{"documentation","move"}]
for path in sys.argv[1:]:
    r = json.loads(open(path).readline().split(" ",1)[1])
    out = {}
    for x in r["rows"]:
        if x["relation"] != "same" or x.get("element") == "task": continue
        k = {x["local"].split()[0], x["peer"].split()[0]}
        if len(k) < 2 or (k not in D and k not in EXTRA): continue
        c = out.setdefault(x["strategy"], [0,0,0])
        c[0] += 1
        lost = set() if x["lost"]=="-" else set(x["lost"].split(","))
        lao = set(x.get("labelAsOracle","").split(",")) - {""}
        c[1] += not lost and x["clash"]=="-"
        c[2] += not (lost - lao) and x["clash"]=="-"
    print(r["model"], {s: f"{v[1]}/{v[0]} strict, {v[2]}/{v[0]} label as bpmn-js" for s, v in out.items()})

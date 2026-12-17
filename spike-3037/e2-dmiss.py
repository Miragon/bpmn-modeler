"""E2: the D and wider same-element rows a strategy does not keep, per model."""
import json, sys
D_KINDS = [{"rename","documentation"},{"rename","attribute"},{"rename","move"},{"labelMove","move"},{"label","waypoint"},{"extension","rename"},{"extensionItem","rename"}]
name = sys.argv[2]
for line in open(sys.argv[1]):
    r = json.loads(line[line.find("{"):])
    for x in r["rows"]:
        if x["strategy"] != name or x["relation"] != "same": continue
        l, p = x["local"].split()[0], x["peer"].split()[0]
        if l == p: continue
        d = {l, p} in D_KINDS
        kept = x["lost"] == "-" and x["clash"] == "-"
        if not kept and (d or len(sys.argv) > 3):
            print(r["model"], "D" if d else "W", x.get("element"), x["local"], "x", x["peer"], "|", x["outcome"][:60], "| lost", x["lost"], "| clash", x["clash"])

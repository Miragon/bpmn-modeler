"""E2 verify: summary of a fuzz log with the verify fields. Usage: python3 -I vfuzz.py <log> [--list]"""

import json
import sys
from collections import Counter


def rows(path):
    for line in open(path):
        at = line.find("WAY4_FUZZ_RESULT ")
        if at >= 0:
            yield json.loads(line[at + len("WAY4_FUZZ_RESULT "):])


data = [r for r in rows(sys.argv[1]) if "skipped" not in r]
skipped = [r for r in rows(sys.argv[1]) if "skipped" in r]
lst = "--list" in sys.argv
print(f"cases {len(data)} skipped {len(skipped)}")
print(f"path {dict(Counter(r['path'] for r in data))}")
for s in ("e3c", "way4"):
    print(f"{s} {dict(sorted(Counter(r[s] for r in data).items()))}")
el = [r for r in data if r["path"] == "element"]
print(f"element merge {dict(Counter((r.get('elementMerge') or '').split(':')[0] for r in el))}")
gained = [r for r in data if r["e3c"].startswith("refused") and r["way4"].startswith("written")]
print(f"gained (E3c refused, Way4 wrote): {len(gained)}")
for s, k, ko in (("e3c", "silentE3c", "labelAsOracleE3c"), ("way4", "silentWay4", "labelAsOracleWay4")):
    lossy = [r for r in data if r[k]]
    print(f"{s} silent (label-oracle excused): {len(lossy)} cases, by path {dict(Counter(r['path'] for r in lossy))}; "
          f"strict (+labelAsOracle) {len([r for r in data if r[k] or r[ko]])} cases")
    if lst:
        for r in lossy:
            print(f"   {r['index']} {r['local']} x {r['peer']} ({r['relation']}) {r['path']} {r[s]}: {r[k]}")
    if lst:
        for r in data:
            if r[ko] and not r[k]:
                print(f"   labelAsOracle {r['index']} {r['local']} x {r['peer']} {r['path']}: {r[ko]}")
# delete x modify
dm_same = [r for r in data if r.get("deleteModify") == "same"]
print(f"delete x modify same: {len(dm_same)}; way4 {dict(Counter(r['way4'] for r in dm_same))}; e3c {dict(Counter(r['e3c'] for r in dm_same))}")
dels = [r for r in data if r["local"].startswith("delete") or r["peer"].startswith("delete")]
print(f"any case with a delete: {len(dels)}; way4 {dict(Counter(r['way4'].split(':')[0] for r in dels))}; way4 silent {sum(bool(r['silentWay4']) for r in dels)}")
print(f"  element merge on delete cases: {dict(Counter((r.get('elementMerge') or r['path']).split(':')[0] for r in dels))}")
if lst:
    for r in dels:
        if r["way4"].startswith("written") and r["path"] == "element":
            print(f"   delete written by element merge: {r['index']} {r['local']} x {r['peer']} ({r['relation']})")
# opens
written = [r for r in data if r["way4"].startswith("written")]
v = [r for r in written if r.get("verify", {}).get("registry") is not None]
def far_new(r):
    side = set(r["verify"].get("sideFar", []))
    return [i for i in r["verify"]["registry"]["farLabels"] if f"{i}_di" not in side]
print(f"opens, written way4 {len(written)} (element path {sum(r['path']=='element' for r in written)}): "
      f"warnings>0 {sum((r['opens'] or {}).get('warnings',0)!=0 for r in written)}, "
      f"edgesBroken {sum((r['opens'] or {}).get('edgesBroken',False) for r in written)}, "
      f"labelsFarNew(E2 check) {sum(bool((r['opens'] or {}).get('labelsFarNew')) for r in written)} "
      f"by path {dict(Counter(r['path'] for r in written if (r['opens'] or {}).get('labelsFarNew')))}")
print(f"  verify registry: undocked {sum(bool(r['verify']['registry']['undocked']) for r in v)} "
      f"by path {dict(Counter(r['path'] for r in v if r['verify']['registry']['undocked']))}; "
      f"far labels not far on a side {sum(bool(far_new(r)) for r in v)} by path {dict(Counter(r['path'] for r in v if far_new(r)))}")
for s, key in (("way4", "labelsWay4"), ("e3c", "labelsE3c")):
    lw = [r for r in data if r.get("verify", {}).get(key)]
    for f in ("synthOk", "synthOff", "bothOff", "offOracle"):
        hit = [r for r in lw if r["verify"][key][f]]
        print(f"  labels {s} {f}: {len(hit)} of {len(lw)} by path {dict(Counter(r['path'] for r in hit))}")
# offOracle only where way4 wrote and e3c refused or texts differ
diff = [r for r in data if r.get("verify", {}).get("labelsWay4") and not r["verify"].get("sameText")]
print(f"way4 written with a text other than E3c's: {len(diff)}; offOracle {sum(bool(r['verify']['labelsWay4']['offOracle']) for r in diff)}; "
      f"synthOff {sum(bool(r['verify']['labelsWay4']['synthOff']) for r in diff)}; bothOff {sum(bool(r['verify']['labelsWay4']['bothOff']) for r in diff)}")
if lst:
    for r in diff:
        l = r["verify"]["labelsWay4"]
        if l["offOracle"] or l["synthOff"] or l["bothOff"]:
            print(f"   {r['index']} {r['local']} x {r['peer']} ({r['relation']}) {r['path']}: off {l['offOracle']} synthOff {l['synthOff']} bothOff {l['bothOff']} silent {r['silentWay4']}")
    for r in v:
        if far_new(r) or r['verify']['registry']['undocked']:
            print(f"   opens {r['index']} {r['local']} x {r['peer']} {r['path']}: far {far_new(r)} undocked {r['verify']['registry']['undocked']}")

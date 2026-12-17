"""Spike #3037 E2: summary of the Way 4 fuzz (WAY4_FUZZ_RESULT lines of elementKeyedFuzz.browser.spec.ts).

Usage: command python3 -I e2-fuzz.py <fuzz log> [--list]

Prints: cases, relations, the path (line merge merged, element merge reached, line bound), each strategy's
results (written, alreadyMerged, refused by reason), silent losses for E3c and Way 4 (cases and entries,
split by path), delete x modify (same element; linked), the opens checks of written Way 4 results, and
what the element merge made of the cases it reached. --list prints every case with a Way 4 silent loss.
"""

import json
import sys
from collections import Counter


def rows(path):
    for line in open(path):
        at = line.find("WAY4_FUZZ_RESULT ")
        if at >= 0:
            yield json.loads(line[at + len("WAY4_FUZZ_RESULT "):])


def main():
    data = [r for r in rows(sys.argv[1]) if "skipped" not in r]
    print(f"cases {len(data)}")
    print(f"relations {dict(Counter(r['relation'] for r in data))}")
    print(f"path {dict(Counter(r['path'] for r in data))}")
    for strategy in ("e3c", "way4"):
        print(f"{strategy} results {dict(sorted(Counter(r[strategy] for r in data).items()))}")
    for strategy, key in (("e3c", "silentE3c"), ("way4", "silentWay4")):
        lossy = [r for r in data if r[key]]
        print(f"{strategy} silent losses: {len(lossy)} cases, {sum(len(r[key]) for r in lossy)} entries; "
              f"by path {dict(Counter(r['path'] for r in lossy))}; "
              f"by result {dict(Counter(r[strategy].split(':')[0] for r in lossy))}")
    for strategy, key in (("e3c", "labelAsOracleE3c"), ("way4", "labelAsOracleWay4")):
        rows_ = [r for r in data if r.get(key)]
        print(f"{strategy} label as bpmn-js plays both (not counted): {len(rows_)} cases")
    element = [r for r in data if r["path"] == "element"]
    print(f"element path: {len(element)} cases; element merge "
          f"{dict(Counter((r['elementMerge'] or '').split(':')[0] for r in element))}; "
          f"way4 {dict(Counter(r['way4'] for r in element))}")
    for scope in ("same", "linked"):
        dm = [r for r in data if r.get("deleteModify") == scope]
        print(f"delete x modify ({scope}): {len(dm)} cases; way4 {dict(Counter(r['way4'].split(':')[0] for r in dm))}; "
              f"e3c {dict(Counter(r['e3c'].split(':')[0] for r in dm))}; "
              f"way4 silent {sum(bool(r['silentWay4']) for r in dm)}")
    written = [r for r in data if r.get("opens")]
    print(f"opens over {len(written)} written way4 results: warnings>0 {sum(r['opens']['warnings'] != 0 for r in written)}, "
          f"edges broken {sum(r['opens']['edgesBroken'] for r in written)}, "
          f"new far labels {sum(bool(r['opens']['labelsFarNew']) for r in written)} "
          f"(by path {dict(Counter(r['path'] for r in written if r['opens']['labelsFarNew']))})")
    gained = [r for r in data if r["e3c"].startswith("refused") and r["way4"].startswith("written")]
    print(f"refused by E3c, written by way4: {len(gained)}; of them with a way4 silent loss {sum(bool(r['silentWay4']) for r in gained)}")
    if "--list" in sys.argv:
        for r in data:
            if r["silentWay4"]:
                print(f"  {r['index']} {r['local']} x {r['peer']} ({r['relation']}) path {r['path']} "
                      f"way4 {r['way4']} e3c {r['e3c']}: {r['silentWay4']}")


main()

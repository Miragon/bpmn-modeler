# #3037 lever study, E0: baseline on today's main

Branch `spike-3037/way4-base` = `spike-3037/way2-composite` (940160f5) with `origin/main` (fda07fa7) merged,
2026-12-16. No go / no-go: E0 is the reference that E1 and E3c are read against.

## Merge

Two files conflicted, not four: `apps/bpmn-webview/src/testing/hostDocument.ts` and `emulatedExtensionHost.ts`.
The harness spec and `emulatedExtensionHost.spec.ts` merged without a conflict.

- `HostDocument` keeps main's `PageSyncBase` stand-in (#3133: `baseOf`, the page's last write, `baseContent`) and
  the composite's settable `crossingEdits`, `writeMergedAt` and `advanceRevision`. The revision-text store is gone,
  so is `recordRevisionText`. `recordPageWrite` is the old `finally` block, now public.
- `EmulatedExtensionHost` keeps the composite's core merge, verdict wait and applied-through sequence, and main's
  hidden page (`hidePage` / `showPage`) and `baseContent` on syncs and flushes.
- `coreCrossingEditMerge.ts` follows main's `CrossingEditMerge.merge(editorId, ours, base)`: it asks the document
  for the `PageSyncBase` answer and records the page write afterwards, as `EditorDocumentSync.sync` does.
- `emulatedExtensionHost.spec.ts`: a first sync carries the imported text, as the page sends it since #3133.
  Without it the host has no base and refuses with `noBase`.

Checks: `apps/bpmn-webview/src/testing` 157/157, bpmn-webview typecheck, eslint on the four files.

## Proof: holds

`pageLineMergeOnly` (page, core merge host, replay off) against `ourHost`, pair by pair (`composite-q1.py`):

| Model | Pairs, same lost + clash + refusal | Refused (ourHost / page host) | `baseWrong` / `firstSyncAt` / `openedDiffers` | `hostDiffers` |
|---|---|---|---|---|
| small | **841** / 841 | 64 / 64 | 0 / 0 / 0 | 2 |
| gateway | **2209** / 2209 | 178 / 178 | 0 / 0 / 0 | 1 |
| lanes | **841** / 841 | 66 / 66 | 0 / 0 / 0 | 2 |

Pair counts are unchanged: main touched neither the models nor the pair generation. `ourHost` and `ourHostUngated`
are row for row identical (outcome, lost, clash) to a run of the pre-merge branch (940160f5, same day). #3168's
element rule refuses no pair that was admitted before, and #3133 does not reach the offline strategies.

## Reference per frozen row (ourHost, today's product with #3168)

| Frozen row | small | gateway | lanes |
|---|---|---|---|
| Both kept: task | 12/16 (75.0 %) | 14/18 (77.8 %) | 12/16 (75.0 %) |
| Both kept: event, gateway, flow | 8/22 (36.4 %) | 7/42 (16.7 %) | 8/22 (36.4 %) |
| Same property: peer wins, told | 21/21, 0 local, 0 mixed | 35/35, 0 local, 0 mixed | 21/21, 0 local, 0 mixed |
| Different elements: pairs | 696 | 1972 | 696 |
| both kept | 678 | 1920 | 676 |
| refused with a notice (all `sameLines`) | 0 | 38 | 2 |
| merged, route mixed without a notice | **18** | **14** | **18** |
| misplaced (merged rows) | 0 | 0 | 0 |
| Every result opens (clean rows) | 777: 0 warnings, 0 broken edges, 0 far labels | 2031: 0 warnings, 0 broken edges, 2 far labels (#3161) | 775: 0 / 0 / 0 |

Flow rename against flow rename (`label/label`): 3/3, 5/5, 3/3 peer wins, refused.

## Route pairs at the two ends of one flow (`route-pairs-e0.py`)

| Class | small | gateway | lanes |
|---|---|---|---|
| move x move | 6 mixed | 4 mixed, 6 refused `sameLines` | 6 mixed |
| move x bend | 6 mixed | 5 mixed, 5 refused `sameLines` | 6 mixed |
| bend x move | 6 mixed | 5 mixed, 5 refused `sameLines` | 6 mixed |
| total | 18 mixed | 14 mixed, 16 refused | 18 mixed |

Every mixed value among ourHost's merged rows is one of these route pairs; no other row mixes. The 16 refused on
gateway are all on the gateway's own flows (`Flow_2`, `Flow_3`, `Flow_5`), the local edit lost with a notice; which
lines overlap there was not traced. On the gateway's flows 2 pairs still mix (`Gateway_Approved` x bend `Flow_2`,
both orders). The list by id is in `e0-logs/route-mix-pairs.json`; summaries in `e0-logs/`.

## Gate cost (`MERGE_COST=1 BpmnCrossingEditRules.cost.spec.ts`, three runs, load 0.2-0.5)

| Nodes | clean median | warning median | route median | first |
|---|---|---|---|---|
| 500 | 45 / 36 / 38 ms | 66 / 62 / 67 ms | 40 / 40 / 43 ms | 93 / 83 / 90 ms |
| 2000 | 139 / 137 / 136 ms | 276 / 258 / 270 ms | 163 / 159 / 173 ms | 144 / 145 / 136 ms |

Run 1 at 500 nodes is 20 % above runs 2 and 3; 2000 varies by 2 % (clean) to 7 % (warning, route).

## Rerun

```sh
VITE_PEER_SIM=1 VITE_PEER_SIM_ONLY='^pairs$' VITE_PEER_SIM_PAIR_MODELS=<small|gateway|lanes> \
  VITE_PEER_SIM_PAGE_STRATEGIES='^pageLineMergeOnly$' corepack yarn vitest run --project bpmn-webview-browser \
  --silent=false apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts > pairs-<model>.log 2>&1
grep -h PEER_PAIRS_RESULT pairs-*.log | sed 's/^.*PEER_PAIRS_RESULT /PEER_PAIRS_RESULT /' > pairs-all.jsonl
python3 spike-3037/composite-q1.py pairs-all.jsonl none pageLineMergeOnly   # proof
python3 spike-3037/pairs-q1.py pairs-all.jsonl ourHost                     # D, S, Q3
python3 spike-3037/different-vs-ourhost.py pairs-all.jsonl pageLineMergeOnly
python3 spike-3037/route-pairs-e0.py pairs-all.jsonl route-mix-pairs.json   # route pairs, JSON list
```

Three models in parallel: 26 min wall (gateway), 10 min for small and lanes. The analysis scripts needed no change:
the `PEER_PAIRS_RESULT` format is the same.

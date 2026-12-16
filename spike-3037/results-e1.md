# #3037 lever study, E1: anchored line diff (H4)

Branch `spike-3037/e1-anchored-diff`, made from `spike-3037/way4-base` (543bebe6, E0), 2026-12-16. The go and
no-go lines are the frozen ones from the #3037 comment of 2026-12-16. Reference: E0 (`results-e0.md`).

**Verdict: neither variant reaches go, and neither hits a no-go line.** The twin fuzz keeps 13.6 % of Myers'
misplacements (11.8 % with DI), and the line allows 10 %. Variant (b) also costs +11.5 ms at 2000 nodes (median of
8 runs), and the line allows +10 ms. No gate row gets worse. The gate admits no misplacement under either variant.
"Different elements" equals E0 on every row. On the pairs the anchored merge writes the same text as Myers on every
pair, so it changes nothing there.

## What was built

- `lineMerge.ts`: a `LineAlignment` option, `"myers"` (default) or `"anchored"`, on `MergeLinesOptions` and as
  the third parameter of `lineChanges`. The anchored option pairs lines that carry ` id="…"` and occur exactly
  once in each text. It keeps the longest run of them that rises on both sides (patience LIS) and runs the
  existing Myers diff in each gap. `MAX_LINE_EDITS` is summed over the gaps. `slideDown`, `sameOnce` and
  `sameStartClash` run unchanged on the hunks. The default path is the old code, so designIQ's port stays the same.
- The option is threaded through `mergeCrossingEdit(sides, { alignment })`,
  `elementsMisplacedByMerge(merged, sides, alignment)` and `bpmnElementIdsChangedBetween(base, edited, alignment)`.
  It also reaches the core: `BpmnCrossingEditRules(parser, { merge, gate })`, plus an optional
  `CrossingEditDocumentRules.mergeAlignment` that `CrossingEditMerge` passes to the merge. It reaches the emulator's
  gate as `admitMergedBpmn(merged, sides, alignment)` and `mergedBpmnGateReason`.
- Harness strategies: `ourHostAnchored` (a: anchored merge, Myers gate), `ourHostAnchoredGate` (b: anchored merge,
  anchored gate) and `ourHostAnchoredUngated`. Ungated rows also log `gateWhyMyers` and `gateWhyAnchored`, which
  give the gate's verdict, or `misplaced:<ids>` where `elementsMisplacedByMerge` refuses. `ourHostAnchoredUngated`
  rows also log `sameTextAsMyers`.
- Tests written first: 6 in `lineMerge.spec.ts`, 3 in `bpmnElementBlocks.spec.ts`. All shared (471), modeler-core
  editorSession and bpmn (1858) and webview testing (157) specs pass, as do the typechecks and eslint.

## Gate case table (`BpmnCrossingEditRules.e1.spec.ts`, E1_CASES=1)

Each row went through the core (`EditorDocumentSync`, moddle gate) under each variant, on the direct path. The
write-race path was not run per variant.

| Rows | Myers (today) | (a) anchored merge | (b) anchored merge and gate |
|---|---|---|---|
| 0-37, 41 (39 rows) | as expected | same class, same text | same class, same text |
| 38 twin, the document moved B past C, we changed C | refused `invalidMerge` (change in B) | **merged, change in C** | **merged, change in C** |
| 39 twin, we moved B (type), the document changed C | refused `invalidMerge` (change in B) | **merged, change in C** | **merged, change in C** |
| 40 twin with DI, both | refused `invalidMerge` (change in B) | **merged, change in C, B_di moved** | **merged, change in C, B_di moved** |

On rows 38-40 the anchored merge puts the change into the right twin. Both gate readings then find nothing
misplaced, so the gate admits the merge. The row's class changes from refused to merged. No row gets worse.

## Twin fuzz (`e1/twin-fuzz-gen.py`, `BpmnCrossingEditRules.e1fuzz.spec.ts`, `e1/twin-fuzz-eval.py`)

`plain` makes exactly fuzz.py's draws: the same 3000 seeds, sizes 3/4/6, edit kinds and calls of `random`.
Each text is wrapped in a definitions element so the core gate can parse it. Check: git merge-file gives Myers
332 / ok 1188 and patience 28 / ok 1600, on fuzz.py's bare text and on the wrapped text, the same as the lever
study. `di` adds a BPMNShape per twin, a `move` edit kind (bounds shifted, so they can repeat a neighbour's), and
the DI block moved to the end on `type` and `undoDelete`. WRONG is fuzz.py's rule. In `di` each element is read
together with its shape.

| Set | Merge | ok | WRONG | refused (sameLines) | WRONG admitted by the gate (Myers / anchored reading) | ok admitted |
|---|---|---|---|---|---|---|
| plain | Myers (`mergeCrossingEdit` today) | 1432 | **667** | 901 | 0 / 0 | 1407 |
| plain | anchored | 2199 | **91 (13.6 %)** | 710 | 0 / 0 | 2151 |
| di | Myers | 1655 | **516** | 829 | 0 / 0 | 1638 |
| di | anchored | 2263 | **61 (11.8 %)** | 676 | 0 / 0 | 2229 |

- Changes per seed, Myers to anchored (plain / di): WRONG to ok 383 / 305, WRONG to refused 258 / 194, WRONG to WRONG
  26 / 17, refused to ok 410 / 321, refused to WRONG 63 / 43, ok to WRONG 2 / 1, ok to refused 24 / 17.
- New WRONG (anchored WRONG where Myers was not): 65 / 44. The gate admits none of them under either reading.
- The two gate readings give the same verdict and the same misplaced list on every merged text of both sets.
  `elementsMisplacedByMerge` flags every WRONG text, plus one that fuzz.py's rule judges ok.
- Our Myers merge misplaces 667, about twice git's Myers (332): git also conflicts on adjacent hunks, and ours
  does not. Measured against git's 332, the anchored 91 would be 27 %.
- About half of the anchored WRONG cases (44 / 91 plain, 26 / 61 di) have an element that both sides changed. In
  the other half, one side moved a twin whose body repeats its neighbour's. Inside one gap between anchors, Myers
  then pairs the moved block's head and body apart, and the other side's edit at the gap's edge mixes them. Most
  of these end as a duplicate id or a mixed element.
- 48 / 34 correct anchored merges are refused: 32 / 22 as `sameProperty`, 16 / 12 as `invalidMerge`. Of those 16,
  15 hold a twin that both sides moved twice (a duplicate id, which fuzz.py's rule does not judge).

## Pairs of E0 (offline strategies only, `e1-logs/run-pairs.sh`, 235 s for three models in parallel)

- `ourHost` and `ourHostUngated` match E0 on every row of all three models (outcome, lost, clash, placed), with
  the random ids of appended elements normalized.
- `ourHostAnchored` and `ourHostAnchoredGate` match `ourHost` on every row: 841 / 2209 / 841, 0 differ. Every
  merged pair (789 / 2047 / 787) gets a text byte-identical to the Myers merge (`sameTextAsMyers`).
- `elementsMisplacedByMerge` refuses **0** pairs on every model, under both merges and both readings. The ungated
  merges that are not admitted are `invalidMerge` 5 / 7 / 5 and `sameProperty` 7 / 9 / 7, from the other rules.

| Frozen row | Its line | E0 (small / gateway / lanes) | (a) | (b) |
|---|---|---|---|---|
| Both kept: task | go 100 % / no-go <90 % | 75.0 / 77.8 / 75.0 % | same | same |
| Both kept: event, gateway, flow | go >=90 % / no-go <75 % | 36.4 / 16.7 / 36.4 % | same | same |
| Same property | peer wins with notice every time | 21/21, 35/35, 21/21; 0 local, 0 mixed | same | same |
| Different elements | no row worse than E0 | 696 / 1972 / 696 pairs | 0 rows differ | 0 rows differ |
| Every result opens | no new warning | 0 warnings, 2 far labels on gateway (#3161) | same | same |
| Route mixes without notice | (E3c) | 18 / 14 / 18 | 18 / 14 / 18 | 18 / 14 / 18 |

`different-vs-ourhost.py` reports "fixed 2 / 27" on lanes and gateway. That is an artifact: today's placement on
a refused row is read from E0's page row, and the anchored strategies refuse exactly those rows as ourHost does.

## Gate cost (`MERGE_COST=1 MERGE_COST_VARIANTS=… BpmnCrossingEditRules.cost.spec.ts`, 8 runs)

The variants ran in turn within each run. `diffMedianMs` (runs 4-8) times only the merge's two line diffs and the
element rule's three, without parse and write. Load was 1.0-2.2: the VM is shared with other runs.

| 2000 nodes | Myers | (a) delta per run | (a) median delta | (b) delta per run | (b) median delta |
|---|---|---|---|---|---|
| clean median | 134-168 ms (median 142.5) | +6 +5 +2 +2 +5 -16 +4 +7 | **+4.5 ms** | +11 +10 +8 +22 +12 +5 +15 +12 | **+11.5 ms** |
| warning median | 270-325 ms | | +2.5 | | +6.0 |
| route median | 165-227 ms | | +2.5 | | +7.0 |
| line diffs only | 33-38 ms | +3 +3 +3 +3 +0 | +3 | +8 +8 +7 +8 +4 | +8 |

At 500 nodes the clean median moves by +1 (a) and +2 (b) ms. Myers' own clean median varied by 25 % between runs
(134-168 ms). The line-diff timing is steadier, and it puts (a) at +3 ms and (b) at +8 ms.

## Against the frozen E1 lines

| Line | (a) anchored merge, Myers gate | (b) anchored merge and gate |
|---|---|---|
| Go: no gate row changes its class | 39 / 42 unchanged; rows 38-40 change from refused to merged (right twin) | the same |
| Go: rows 38-40 land in the right twin | met (all three) | met |
| Go: at most 10 % of Myers' misplacements in the twin fuzz | **not met**: 91 / 667 = 13.6 % (di 61 / 516 = 11.8 %) | **not met**, the same |
| Go: Different elements no row worse than E0 | met (0 rows differ) | met |
| Go: at most +10 ms at 2000 nodes | met: +4.5 ms (median delta, 8 runs) | **not met**: +11.5 ms (median delta; +8 ms on the line diffs alone) |
| No-go: a gate row worse | not hit | not hit |
| No-go: a new misplacement the gate admits | not hit: 65 / 44 new WRONG, 0 admitted | not hit |
| No-go: any regression in Different elements | not hit | not hit |

Read literally, "no gate row changes its class" fails on rows 38-40, because they change from refused to a correct
merge. The next line asks for exactly that landing ("the gate may still refuse"), so this report does not count the
change against go and leaves the reading to the user. With or without that reading, neither variant is a go,
because of the fuzz line, and for (b) the cost line too.

The gate's anchored reading changes no verdict anywhere: not in the case table, the fuzz or the pairs. It only
costs time.

## Rerun

```sh
E1_CASES=1 corepack yarn vitest run --project modeler-core --silent=false \
  libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/BpmnCrossingEditRules.e1.spec.ts
python3 -I spike-3037/e1/twin-fuzz-gen.py 3000 plain fuzz-plain.json --git   # and: 3000 di fuzz-di.json
E1_FUZZ_CASES=fuzz-plain.json E1_FUZZ_OUT=fuzz-plain-out.jsonl corepack yarn vitest run --project modeler-core \
  libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/BpmnCrossingEditRules.e1fuzz.spec.ts
python3 -I spike-3037/e1/twin-fuzz-eval.py fuzz-plain.json fuzz-plain-out.jsonl
spike-3037/e1-logs/run-pairs.sh      # then: python3 -I spike-3037/e1/pairs-e1.py pairs-all.jsonl,
                                     # pairs-q1.py, different-vs-ourhost.py, route-pairs-e0.py as in E0
RUNS="1 2 3" spike-3037/e1-logs/run-cost.sh; python3 -I spike-3037/e1/cost-e1.py cost.out
```

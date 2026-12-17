# Spike #3037 E2 verify: an adversarial re-run of Way 4 "scoped"

Checked: branch `spike-3037/way4-element-text-merge`, head ba56fc3d, against the frozen lines in the comment of 2026-12-17. No line was changed. Verify instrumentation is on branch `spike-3037/e2-verify`; see "Commands".

## Verdict

**The no-go stands.** The owner's label decision would not by itself make E2 a go. E2's report has two claims that are wrong:

1. **"The element merge itself writes no far label."** On fresh seeds it writes 2. E2's own opens check flags both: seed 2026 #933 `move End_2 -90,-110 × documentation End_2` and seed 31337 #172 `move End_2 -107,-80 × rename End_2`. In both, bpmn-js put the moved side's label *above* the shape, two lines high. H3 anchors on the top and takes the other side's one-line size. The label ends 23.5 px above its event, and bpmn-js playing both edits puts it 13.5 px lower. No notice is given.
2. **"Met with the label oracle" for No silent loss.** The checker (`propertyOutcomes`) judges a label's bounds only when a side moved *nothing but* that label. Any other label change is not judged: rename × move, attribute × move, documentation × move and rename × attribute. A planted 6 px shift in H3 hit 17 results, and the checker caught 6 of them. So the two misplacements above count as 0 losses, and the label oracle cannot excuse what the checker never sees. Judged against bpmn-js, they are silent losses under the proposed rule as well.

## Per frozen line

| Line | E2 says | Verified | Verdict |
|---|---|---|---|
| D tasks | 16/16, 18/18, 16/16 | Same on re-run: q1 output byte-identical. Label bounds are not judged (see 2) | **met** |
| D events, gateways, flows | 22/22, 38/42, 22/22 | Same on re-run, byte-identical | **met** (gateway 90.5 %) |
| S | 21/35/21 refused, peer wins, 0 local, 0 mixed | Same on re-run | **met** |
| Different elements | 2 gateway rows worse (strict) | Same on re-run: e2-pairs output byte-identical; worse 2, better 5 | **not met** |
| Merge p95 incl. gate, 500 / 2000 | worst 83 / 337 ms | 2 runs: worst 129 / 578 ms, including adversarial cases (below) | **met** |
| Every result opens | not met as written; far labels only from the line merge | 0 warnings and 0 broken or undocked edges over 2,560 written results. Far labels on 39 results, **2 of them from the element merge** (correction 1) | **not met**, also for Way 4's own path |
| No silent loss | not met strict; met with the label oracle | Strict: 17 cases over 4 fresh seeds, all `labelAsOracle`. Correction 2: 2 element-merge labels that are neither side's nor bpmn-js's are not counted | **not met**, and not met under the proposed label rule either |
| Delete × modify, one element | all refused | 168/168 exhaustive pairs and 689/689 seeded cases refused with the sameLines notice, 0 merged | **met** |

## (a) The checker and fresh seeds

**Planted losses** (seed 5, 300 cases, each plant reverted after its run):

- **Plant A** (`tagAttributeMerge.mergedValue` drops our side's value): the planted run is compared with an unplanted run by a hash of each merged text.
  - 6 element-merge results changed, and all 6 were caught, e.g. `local:Task_A.camunda:jobPriority` and `local:End_1.name`.
  - The other hash differences come from the random ids of append and addInside, not from the plant.
  - So the checker does inspect attributes and names of elements both sides changed.
- **Plant B** (H3 label +6 px in x):
  - 17 results got a misplaced label. E2's checker caught 6: the ones where one side only moved the label.
  - It missed 11 (65 %), among them `rename End_2 × move End_2`, `attribute Gateway_1 × rename Gateway_1` and `move Gateway_1 × rename Gateway_1`.
  - Comparing every label with bpmn-js playing both edits caught 17/17.

**Fresh seeds** (7, 2026, 31337, 99; 1000 cases each):

| Measure | 7 | 2026 | 31337 | 99 |
|---|---|---|---|---|
| Written, E3c / Way 4 | 510 / 576 | 498 / 564 | 548 / 598 | 484 / 548 |
| Written by the element merge | 66 | 66 | 50 | 64 |
| Silent loss, strict (all `labelAsOracle`) | 3 | 4 | 3 | 7 |
| Silent loss with the label oracle (E2's checker) | 0 | 0 | 0 | 0 |
| Element-merge labels more than 1 px off bpmn-js playing both | 14 | 16 | 7 | 9 |
| Of them displaced (centre x or top off by more than 1 px) | 0 | 1 | 1 | 0 |
| E3c line-path labels off bpmn-js (for reference) | 36 | 21 | 22 | 40 |

Of the 46 element-merge labels that are off bpmn-js:

- **44 differ in size only.** The centre x and the top are within 1 px. These are cases where bpmn-js re-measures a label on a documentation or attribute edit (End_2 26×14 → 27×14, End_1 47 → 44 wide), or holds a two-line 26×27 box.
- They take one side's measure, not the re-measure bpmn-js would make. E3c's line merge writes the same kind (21–40 per seed).
- They are cosmetic, but they are not "±1 px of bpmn-js".
- **The other 2 are corrections 1 and 2.**

## (b) Delete × modify

**Exhaustive run** (`VITE_WAY4_FUZZ_DELETE_MODIFY=1`): every deletable element is deleted against every other edit kind, of the element itself and of everything the delete takes with it. That covers its flows, its neighbours and the sub-process's children. Both directions: 696 pairs.

- **Same element:** 168/168 refused, `sameLines` (notice: "touch the same lines, and the document's change was kept"). The element merge's reason is `deleteModify` in every case.
- **Taken along:**
  - Every edit of a flow or a sub-process child the delete removes is refused, e.g. delete Sub_1 × edits of Sub_Start, Sub_Task, Sub_End, Flow_S1 and Flow_S2: 40/40.
  - 274 are written, all edits of a surviving neighbour, and identical to E3c.
  - 0 silent losses.
  - Way 4 writes no delete case that E3c refused.
- **Seeded:** 176/183/150/180 same-element cases over the fresh seeds, all refused.

## (c) Pairs (small, gateway, lanes), re-run

The same harness, `VITE_PEER_SIM_LABEL_ORACLE=1`. Load was 0.59 at the start and 2.23 at the end.

`pairs-q1.py` and `e2-pairs.py` give byte-identical outputs to E2's `q1.txt` and `e2-pairs.txt`:
- D, S and Q3 for all three strategies;
- Different elements worse 2 / better 5 (strict), 0 / 7 with the label oracle;
- churn 0.

`pairs-q1.py` is unchanged since E3c. E2's harness change is additive: the label oracle only tags `lost` entries.

## (d) Cost

**Setup**
- `ElementKeyedMerge.cost.spec.ts`, 41 interleaved runs, gate and write included.
- Extra adversarial cases:
  - `route`: a derived route alone, E3c's bend × moved-source case;
  - `routeScoped`: a derived route behind the element merge, the same case plus a rename × attribute of one task;
  - `wide`: 200 tasks renamed by one side and given an attribute by the other.
- Load (1/5/15 min): run 1 0.56 1.80 1.89 → 1.08; run 2 1.08 → 1.48. No other vitest ran.

| Nodes | Case | E3c median / p95 | Way 4 median / p95 (run 1; run 2) |
|---|---|---|---|
| 500 | clean | 59–62 / 83–97 | 60 / 80; 58 / 79 |
| 500 | scoped | 7 / 10–11, refused | 75 / 97; 69 / 94 |
| 500 | route | 79–83 / 101–120 | 90 / 122; 84 / 111 |
| 500 | routeScoped | 20 / 30, refused | 93 / 129; 94 / 126 |
| 500 | wide | 17 / 26–30, refused | 91 / 129; 86 / 115 |
| 2000 | clean | 241–243 / 320–328 | 253 / 321; 243 / 342 |
| 2000 | scoped | 29–30 / 39–40, refused | 318 / 417; 331 / 416 |
| 2000 | refused | 29–30 / 47–48 | 81 / 109; 82 / 110 |
| 2000 | route | 346–356 / 462–463 | 339 / 469; 352 / 429 |
| 2000 | routeScoped | 83–88 / 111–113, refused | 411 / 496; 437 / 578 |
| 2000 | wide | 60–67 / 80–81, refused | 339 / 431; 340 / 458 |

- **Worst p95: 129 ms at 500 nodes and 578 ms at 2000.** The limits are 300 and 1000 ms, so the line is met.
- Absolute times are 20–40 % above E2's runs (clean at 2000: 241–253 ms against 169–210 ms). The bench runs twice the cases, and the machine is the same. This does not change the verdict.
- **The user's cost question.** E3c's fix report (`e3c2/report.md`) measured that one pass is enough: a derived route now costs +23 to +36 ms over today's merge at 2000 nodes, down from +82 to +95 ms. Here a derived-route merge at 2000 nodes has p95 429–469 ms with the gate. Against the clean rename case it is about +105 ms, but the route case also costs more without derivation, so this is not a like-for-like delta.

## (e) Opens, on a sample far above 200

**Sample**
- 2,286 written Way 4 results on fresh seeds, 246 of them written by the element merge, plus 274 delete cases.
- Each result is imported into bpmn-js and read from its registry: every connection's first and last waypoint within 2 px of the bounds of its source and target, and every shape label within 20 px of its shape.

**Results**
- 0 import warnings (the base has 0).
- 0 broken edges (E2's check), 0 undocked connections (registry).
- 39 far labels that no side had (E2's check):
  - 37 on the line path. These are E3c's, as E2 reports.
  - 2 from the element merge (correction 1).
- The registry check finds 15 far labels that no side had, all within those.

## (f) Were the frozen lines applied unchanged?

- **Wording:** yes. E2's table quotes every line correctly, and the verdict "no go as written" follows the lines.
- **Additions:** E2 added a label oracle. It is reported apart and does not replace the strict numbers. That is admissible as an owner question.
- **What does not hold:**
  - The statement "Met if a label equal to bpmn-js counts as kept" for No silent loss and Different elements. The checker does not compare most label changes with bpmn-js, and where they are compared, 2 element-merge labels fail (13.5 px).
  - "0 far labels from the element merge" holds for E2's four seeds only.
- **The cost line** was measured on easy cases only. The adversarial cases stay within the line.

## Commands

```bash
# fuzz with the verify checks (label vs bpmn-js, registry docking), dump on: run-fuzz.sh <label> <seed> <cases> 1
bash run-fuzz.sh s7 7 1000 1; python3 -I vfuzz.py fuzz-s7.log --list
python3 -I labeldiff.py fuzz-s2026.log 933   # base/ours/theirs/merged/oracle label bounds
# delete x modify, exhaustive
bash run-dm.sh dm2 11 0 1; python3 -I vfuzz.py fuzz-dm2.log --list
# pairs, then E2's scripts
bash run-pairs.sh v1 small gateway lanes
python3 -I spike-3037/pairs-q1.py pairs-v1.jsonl ourHost,ourHostDerivedRoute,way4Scoped
python3 -I spike-3037/e2-pairs.py pairs-v1.jsonl
# cost, 2 runs of 41, adversarial cases on
bash cost.sh 2 41
```

Files are in `/tmp/claude-1000/-home-dev-orca-workspaces-bpmn-modeler-volute/5c4012ff-8074-4c0f-a8f8-c026f1c2d103/scratchpad/e2/verify/`:
- `fuzz-*.log` and `fuzz-*.summary.txt`
- `labeldiff.txt`
- `q1-v1.txt` and `e2-pairs-v1.txt`
- `cost.txt` and `cost-*.log`

The plant runs are `fuzz-plantA*.log`, `fuzz-plantB.log` and `fuzz-base5.log`. Nothing was installed beyond `corepack yarn install` in the worktree.

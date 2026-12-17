# Spike #3037 E2: Way 4 "scoped", the element-keyed merge on the host

Branch `spike-3037/way4-element-text-merge`. It was cut from `spike-3037/e3c-derived-route` at a54cec02 (E3c after the fix).

Only the "scoped" variant was run. The element merge runs only where today's line merge (E3c's merge, with derived routes) refuses with `sameLines`. "front" was not run (critique K5).

Every result goes through the unchanged gate:
- the emulator `admitMergedBpmn` in the harness and the fuzz;
- the core `BpmnCrossingEditRules.admitMerged` in the fuzz and the cost bench.

## What was built

All new code lives in `libs/shared/src/textMerge/domain/`, as pure functions written test-first.

### `elementKeyedMerge.ts` (H1)

**How it reads the texts**
- Each text is read as a tree of nodes keyed by `id`. A line that opens a tag with an id starts a node.
- In its parent's lines, a child node is a placeholder line.

**How it merges**
- A node changed on one side is taken from that side.
- A node our side added goes where the line merge places it in its parent.
- The peer's order stands.
- A node both sides changed is merged by `lineMergeOf` inside the node. If that refuses, an aligned diff3 merges each run of lines both sides replaced line for line, tag by tag (H2).

**What it refuses** (the caller reports every refusal as `sameLines`):

| Reason | When |
|---|---|
| `deleteModify` | one side deleted an element the other side changed, the element's subtree included |
| `sameProperty` | both sides changed one attribute, text, bounds, route or edge label differently |
| `renamedId` | an id was changed (via `renamedBpmnIds`) |
| `unreadable` | an id appears twice, the text has a comment or CDATA, or the text is unbalanced |
| `sameLines` | lines that cannot be aligned |

**Geometry is one value** (added after the gateway pairs and the fuzz)
- A shape's `dc:Bounds` and an edge's waypoints are never merged coordinate by coordinate. If both sides changed them differently, the merge refuses.
- An edge's label bounds are treated the same way.
- A label that one side added or removed is refused if the other side changed the bounds or route the label belongs to.

### `tagAttributeMerge.ts` (H2)
- Merges one line three ways, attribute by attribute, plus its text tokens.
- It keeps the peer's attribute order and quoting.
- An attribute only our side added goes at the end. An attribute our side removed is dropped.
- If the tags differ, it returns `notAligned`.
- For a tag both sides changed differently, a resolver is asked first. It can return the values, `clash` or nothing.

### `diGeometryMerge.ts` (H3)
- Places an external label of a shape (event, gateway, data object and so on) relative to its owner.
- Anchors are centre x and top, as bpmn-js lays them in `TextRenderer.getExternalLabelBounds` (K11).
- The result adds the owner's move from one side and the label's own move from one side.
- The size comes from the side that renamed the element, otherwise from the peer.
- A shift within ±1 px counts as bpmn-js re-measuring the label, not as a move. bpmn-js re-measures labels on documentation, attribute and move edits.
- It refuses when:
  - both sides moved the owner or the label differently;
  - both sides renamed;
  - the owner was resized.

### Wiring and measurement
- **Merge option:** `mergeCrossingEdit(sides, { deriveRoutes: true, elementKeyed: true })`. The option is `CrossingEditMergeOptions.elementKeyed`. It is exported from `@miragon/bpmn-modeler-shared`.
- **Pairs harness:** new strategy `way4Scoped`. With `VITE_PEER_SIM_LABEL_ORACLE=1`, each pair's labels are also laid by one bpmn-js playing both edits, peer first. If the strict checker calls a label `lost` but it equals that play within 1 px, the row gets the field `labelAsOracle`. Such labels are reported apart and never removed from `lost`.
- **New seeded fuzz:** `apps/bpmn-webview/src/composition/elementKeyedFuzz.browser.spec.ts`. Details are in the section "The fuzz (critique K3)" below.
- **Cost bench:** `libs/modeler-core/.../crossingEdit/ElementKeyedMerge.cost.spec.ts`. It runs E3c and Way 4 interleaved, through `EditorDocumentSync` with the core gate.
- **Scripts:**
  - `spike-3037/e2-pairs.py`: different elements row by row against E3c, the wider set, churn;
  - `e2-fuzz.py`;
  - `e2-wider.py`;
  - `e2-dmiss.py`.
- **Logs:** `spike-3037/e2-logs/`.

## Frozen lines (comment of 2026-12-17), measured on the head

E3c after the fix is `ourHostDerivedRoute` in the same pairs run. The three values per cell are small / gateway / lanes.

| Line | Go / No-go | E3c after fix | Way 4 scoped | Verdict |
|---|---|---|---|---|
| D tasks | 100 % / below 90 % | 12/16, 14/18, 12/16 | **16/16, 18/18, 16/16 (100 %)** | met |
| D events, gateways, flows | ≥ 90 % / below 75 % | 8/22, 7/42, 8/22 | **22/22, 38/42, 22/22 (100 / 90.5 / 100 %)**. The 4 gateway misses are refused with a notice: move × labelMove Gateway_Approved; label × waypoint Flow_3, both ways; waypoint × label Flow_5 | met (gateway by one pair) |
| S | the peer always wins, with a notice | 21/35/21 refused, peer wins | 21/35/21 refused, peer wins. Label/label (flow rename) 3/5/3 refused. 0 local wins, 0 mixed | met |
| Different elements | no row worse than E3c after the fixes / any regression | kept 678/1920/676; refused 0/35/3; misplaced 0; derived 18/17/15 | small and lanes identical, row by row. Gateway: refused 28 (−7), derived 18 (+1), misplaced 2. Of the 7 rows E3c refused, 4 keep everything, 1 is a route equal to bpmn-js playing both edits, and 2 are explained below. **Strict checker: 2 rows worse. With the label oracle: 0 worse, 7 better** | **not met as written** (2 rows, strict). Met if a label equal to bpmn-js playing both edits counts as kept. Owner decides |
| Host merge p95 incl. gate, 500 / 2000 nodes | 300 / 1000 ms; no-go 600 / 2000 ms | clean p95 60, 61, 61, 60 / 253, 227, 214, 196 | worst p95 over 4 runs: **83 ms** at 500 (scoped merge), **337 ms** at 2000 (clean) | met |
| Every result opens | 0 new warnings, every edge and label in place | pairs Q3: warnings 0, edges 0, labelsNear=false 0/2/0 (#3161) | Pairs: warnings 0, not drawn 0, edges broken 0, labelsNear=false 0/2/0 (the same two as E3c). Fuzz: warnings 0, edges broken 0, **far labels 9/11/6/3 per seed, all from the line merge** that Way 4 leaves unchanged, 0 from the element merge | met for what Way 4 adds. **Not met as written on the fuzz** because of the E3c line merge (see the findings) |
| No silent loss, pairs and the new seeded fuzz | 0 / any | pairs: the 2 lanes route rows (`neither`, derived); fuzz: 0 | Strict checker: pairs 4/12/4 rows, fuzz 4/5/0/4 cases, **every one a label that equals bpmn-js playing both edits (±1 px)**. With that label oracle: 0 on pairs (beyond E3c's 2 lanes route rows, which are unchanged) and 0 on 4 × 1000 fuzz cases | **not met as written** (strict). Met with the label oracle. Owner decides |
| Delete × modify of one element | refused with a notice / merged | refused | fuzz, same element: 168/164/170/169 cases, **all refused** with the sameLines notice, 0 merged | met |

**Reported only**

- **Churn:** 0 rows above 0 over 808 / 2119 / 805 written rows. The merge writes no line that neither side holds outside the elements both sides changed, and nothing is re-serialized.
- **Share kept, every same-element pair of two different kinds of edit:**

  | Strategy | small | gateway | lanes |
  |---|---|---|---|
  | ourHost and E3c | 78/116 (67.2 %) | 92/190 (48.4 %) | 78/116 |
  | Way 4, strict | 105/116 (90.5 %) | 160/190 (84.2 %) | 105/116 |
  | Way 4, with the label oracle | 109/116 (94.0 %) | 170/190 (89.5 %) | 109/116 |

- **The composite's set** (events, gateways and flows: the D kinds plus label move × rename, documentation or attribute, and documentation × move):

  | Strategy | small | gateway | lanes |
  |---|---|---|---|
  | ourHost and E3c | 14/38 | 7/74 | 14/38 |
  | Way 4, strict | 34/38 (89 %) | 60/74 (81 %) | 34/38 |
  | Way 4, with the label oracle | 38/38 (100 %) | 70/74 (95 %) | 38/38 |

  I could not reproduce the composite's exact count of 46/98/46 from the pairs file. So the composite's 80/66/80 % and ourHost's 20/46 are not directly comparable with these figures.

**Verdict:** as the frozen lines are written, this is **no go**. Three lines are not met as written:
- Different elements: 2 gateway rows.
- No silent loss: label rows under the strict checker.
- Every result opens: far labels on the fuzz from the E3c line merge.

Every row behind the first two is a label whose merged bounds equal the bounds one bpmn-js lays when it plays both edits. If the owner counts such a label as kept, as decision 1 did for derived routes, both lines are met. The third line comes from E3c's line merge, not from Way 4.

## The two gateway rows and the label cases

`rename Gateway_Approved × move Task_Fulfil` and `× move Task_Review` (adjacent):
- E3c refused both with a notice.
- Moving the task makes bpmn-js re-place the gateway's label (adaptive label positioning). On the local side the rename re-measures the label.
- Way 4 keeps the rename, places the label where the peer moved it and gives it the renamed size. That equals bpmn-js's play of both edits (`labelAsOracle`).
- `propertyOutcomes` judges the label by the offset of its centre from the shape. The size change moves the centre by more than 2 px, so it reports `peer:Gateway_Approved.di.label` as lost.
- `misplacedElements` flags `Gateway_Approved_di`, because the DI is neither side's.

The fuzz losses are of the same kind, for example `labelMove End_2 × attribute End_2`. The merged label lies at the moved position with the peer's re-measured size of 27 × 14, while ours had 26 × 27. bpmn-js playing both edits gives the identical bounds.

## The fuzz (critique K3)

**Model**
- A participant with two lanes (`flowNodeRef`), start and end events with labels, an exclusive gateway with a label, tasks.
- An expanded sub-process with its own start, task and end.
- 9 flows (`incoming`/`outgoing`, two flow labels), and DI for everything.

**Edits**, made through bpmn-js modeling:
- rename, move (horizontal, vertical, diagonal), label move, attribute, documentation;
- a bend point;
- append (adds a task, a flow and a lane `flowNodeRef`), a task added inside the sub-process;
- delete.

**Case mix**
- Half the cases edit the same element on both sides, a quarter linked elements (a flow and its ends), a quarter any two elements.
- Seeds 3037, 1, 42 and 9001, 1000 cases each, so 4000 in total.

**Each case**
- Both merges, E3c and Way 4, behind both gates.
- `propertyOutcomes` on every element, including the elements both sides changed (it skips none).
- An oracle: one bpmn-js plays both edits, the peer first, or the bend side first against a move.
- The opens checks.

**Results per seed** (3037 / 1 / 42 / 9001)

| Measure | Seed 3037 | Seed 1 | Seed 42 | Seed 9001 |
|---|---|---|---|---|
| Path: line merge merged | 552 | 551 | 548 | 530 |
| Path: reached the element merge | 430 | 428 | 432 | 442 |
| Path: already merged | 18 | 21 | 20 | 28 |
| Element merge merged | 58 | 67 | 57 | 63 |
| Element merge: deleteModify | 197 | 184 | 194 | 191 |
| Element merge: sameProperty | 128 | 133 | 133 | 121 |
| Element merge: sameLines | 47 | 44 | 48 | 67 |
| Written, E3c | 526 | 525 | 524 | 507 |
| Written, Way 4 | 584 | 592 | 581 | 570 |
| Gained: E3c refused, Way 4 wrote | 58 | 67 | 57 | 63 |
| Gained cases with a silent loss | 0 | 0 | 0 | 0 |
| Silent losses (with the label oracle), E3c and Way 4 | 0 | 0 | 0 | 0 |
| Labels equal to bpmn-js playing both, Way 4 | 4 | 5 | 0 | 4 |
| Labels equal to bpmn-js playing both, E3c | 0 | 0 | 0 | 0 |
| Delete × modify, same element: cases | 168 | 164 | 170 | 169 |
| Delete × modify, same element: refused by both | 168 | 164 | 170 | 169 |
| Delete × modify, linked elements: cases | 62 | 35 | 50 | 44 |
| Delete × modify, linked: written, Way 4 = E3c | 28 | 21 | 29 | 17 |
| Delete × modify, linked: silent losses | 0 | 0 | 0 | 0 |
| Written results: warnings | 0 | 0 | 0 | 0 |
| Written results: broken edges | 0 | 0 | 0 | 0 |
| Written results: new far labels, all from the line merge | 9 | 11 | 6 | 3 |

## Cost

Four runs of 41 interleaved merges each. The load average is in `e2-logs/cost.txt`:
- run 1: 3.04 at the start, 2.27 at the end (left over from the fuzz and pairs runs);
- runs 2 and 3: 2.27, then 1.86, then 1.44;
- run 4: 0.62, then 0.98.

| Nodes | Case | E3c median / p95 | Way 4 median / p95 |
|---|---|---|---|
| 500 | clean (renames of two elements) | 40–46 / 60–61 | 41–44 / 57–71 |
| 500 | scoped (rename × attribute of one task) | 5–6 / 8–11, refused | 52–56 / 75–83, merged |
| 500 | refused (two renames of one task) | 5 / 9–11 | 13–14 / 21–22 |
| 2000 | clean | 169–210 / 196–253 | 174–203 / 196–337 |
| 2000 | scoped | 22–25 / 29–39, refused | 211–249 / 268–331, merged |
| 2000 | refused | 23–25 / 31–39 | 54–67 / 72–93 |

- **Clean merges:** Way 4 adds nothing measurable. The medians are within noise of each other.
- **Merges only Way 4 makes:** they cost about the same as a clean merge (element merge plus gate).
- **Refusals:** a merge Way 4 refuses costs +8 ms at 500 nodes and +31 to +42 ms at 2000 nodes, the time to build the three trees.

## Gate, unit tests, checks
- **Gate case table** (`E3C_CASES=1`, 42 rows): byte-identical to E3c after the fix (`e3c2/cases-new.jsonl`). The gate is unchanged: no gate file is touched.
- **Unit tests** (shared, modeler-core, bpmn-webview): 10,346 passed, 1 expected fail, 52 skipped.
  - Element merge spec: 22 cases.
  - H2 spec: 18 cases.
  - H3 spec: 13 cases.
  - crossingEdit spec: 4 new cases.
  - Each spec failed first.
- **Typecheck** (shared, modeler-core, bpmn-webview app and spec): clean.
- **eslint** on every changed file: clean.
- **Architecture spec:** 95/97. The 2 failures are the ones E3c had: `coreCrossingEditMerge.ts` reaching into the core, and the bpmn-js imports in `relaidFlowRoute.ts`. An import cycle the first version introduced (`crossingEdit` ↔ `elementKeyedMerge`) is gone.

## Deviations from the plan (synthesis E2, critique K3/K5/K9/K10/K11)

1. **Base and reference.** The base is E3c after the fix, not E0. As the frozen line says, "Different elements" is compared against E3c after the fixes, in the same pairs run.
2. **The node tree.** It is built from lines and `id`s in the merge itself, not from `bpmnTagsWithOwner` or `bpmnElementBlocks`. The element merge returns the whole text, not hunks. Churn is still 0, and the host write stays the merged text as before (K9).
3. **No fallback to a whole-text merge.** In "scoped" the line merge has already refused, so a refusal of the element merge stays `sameLines`.
4. **Delete × modify** is refused with the existing sameLines notice. There is no notice of its own.
5. **H3**
   - It anchors on centre x and top, as bpmn-js does (K11), not on centre bottom.
   - It knows which side renamed and treats a ±1 px shift as re-measurement, not a move. Without this, D events failed: the first small run reached 18/22.
   - It covers every shape label (K10).
   - Flow labels have no H3. A flow label both sides changed is refused, and so is a label added against a changed route.
6. **New rule beyond the plan.** Bounds, routes and edge labels are one value, never mixed coordinate by coordinate. The gateway pairs showed a waypoint mix, so the rule was added test-first.
7. **The checker gains a label oracle** in the pairs harness and the fuzz. It is reported apart, and the strict numbers are given everywhere.
8. **The fuzz relation "linked"** counts a delete of a flow's end against a change of the flow as delete × modify (linked). The frozen line is measured on the same element.
9. **"front" was not run.**

## Findings for the owner
- **Label rule.** Decide whether a label equal to bpmn-js playing both edits (±1 px) counts as kept, as decision 1 did for routes. That decision settles the lines "Different elements" and "No silent loss".
- **Far flow labels in the E3c line merge.** On the fuzz, E3c's line merge (and so Way 4's line path) writes 29 far flow labels or new event labels:
  - in 4000 cases;
  - with no notice;
  - for example `rename Flow_1 × move Task_A`, or `waypoint Flow_S1 × rename Flow_S1`;
  - each time, the rename adds a label and the other side re-lays the route or moves the shape.

  The pairs do not cover this because their elements already have labels. It is a gap in today's merge, not in Way 4.

## Commands
```bash
# unit, typecheck, eslint, architecture
bash e2-logs/checks.sh
# pairs, offline strategies, label oracle on (scratchpad paths inside)
bash e2-logs/run-pairs.sh r1 small gateway lanes
python3 -I spike-3037/pairs-q1.py r1.jsonl ourHost,ourHostDerivedRoute,way4Scoped
python3 -I spike-3037/e2-pairs.py r1.jsonl
python3 -I spike-3037/e2-wider.py r1-small.jsonl r1-gateway.jsonl r1-lanes.jsonl
# fuzz, 1000 cases per seed
VITE_WAY4_FUZZ=1 VITE_WAY4_FUZZ_SEED=3037 VITE_WAY4_FUZZ_CASES=1000 corepack yarn vitest run \
  --project bpmn-webview-browser --silent=false apps/bpmn-webview/src/composition/elementKeyedFuzz.browser.spec.ts
python3 -I spike-3037/e2-fuzz.py fuzz-f3037.log --list
# cost (record /proc/loadavg)
MERGE_COST=1 MERGE_COST_RUNS=41 corepack yarn vitest run --project modeler-core --silent=false \
  libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/ElementKeyedMerge.cost.spec.ts
# gate case table
E3C_CASES=1 corepack yarn vitest run --project modeler-core --silent=false \
  libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/BpmnCrossingEditRules.cases.spec.ts
```

Nothing was installed.

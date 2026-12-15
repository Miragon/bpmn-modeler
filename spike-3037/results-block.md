<details>
<summary><b>Spike #3037 results (2026-12-15): Way 1 no-go, Way 2 no-go as planned, Way 2 with the line merge in front is still open</b></summary>

The thresholds were frozen before the first run, and no line was moved afterwards. Each way was audited by re-running its analysis. Where an audit found a number or a reason wrong or overstated, this block uses the corrected version and marks it **(corrected)**.

Reference branches, never merged:
- `spike-3037/harness` at f88426493: the per-property check, the new pair kinds and the three models.
- `spike-3037/way1-host-merge` at a317de43c.
- `spike-3037/way2-reapply` at c514c85ee.

Models are given as small / gateway / lanes. The lanes model has the same 4-node, 3-flow structure as the small model and gives the same counts, so the three columns are two independent structures, not three.

`ourHost` is today's line merge. Way 1 runs the line merge first and the element merge only when the line merge refuses (`elementMerge`). Way 2 as planned runs on the page only: make L, `reloadDiagram(P)`, replay, export. It runs under the drop host (`pageReplay`).

### Q1. Are both edits kept when two people change different properties of one element?

| Set | Frozen line (go / no-go) | Today (ourHost) | Way 1 | Way 2 |
|---|---|---|---|---|
| D on tasks | 100 % / below 90 % | 12/16, 14/18, 12/16 (75 / 78 / 75 %) | 16/16, 18/18, 16/16 (100 %) | 12/16, 13/18, 12/16 (75.0 / 72.2 / 75.0 %) |
| D on events, gateways, flows | at least 90 % / below 75 % | 8/22, 7/42, 8/22 (36 / 17 / 36 %) | 16/22, 28/42, 16/22 (72.7 / 66.7 / 72.7 %), stage one only | 20/22, 38/42, 20/22 (90.9 / 90.5 / 90.9 %) |
| S (same property) | 100 % peer wins, each told / any local win or mixed value | 14/21, 26/35, 14/21 told; 7 / 9 / 7 mixed | Same as today: 7 / 9 / 7 mixed (doc/doc 4/6/4, waypoint/waypoint 3/3/3). They come from the line merge in front | 21/21, 35/35, 21/21 peer wins; 0 mixed, 0 local wins |
| Different-element pairs | 0 misplaced, no change against ourHost / any regression | 0 misplaced | **(corrected)** 0 / 13 / 0 rows where the peer loses a value that ourHost kept | 208 / 529 / 206 rows lose a local edit that ourHost kept |
| **Verdict** | | | D tasks go; D events no-go; S no-go; different-element no-go | D tasks **no-go**; D events go; S go; different-element no-go as measured |

Way 1 notes:
- The element merge's own rule keeps both edits on every task pair, rename/attribute on one start tag included.
- Events and gateways miss because an external label is drawn together with its shape. This is stage one's expected miss. Stage two (the DI pre-pass) was not built, because the day-2 gate failed.
- The D measure is slightly lenient: a renamed label that keeps its old size still counts as kept. This does not change the verdict.
- Counting flow label/label pairs as well gives S 17/24, 31/40, 17/24. That is still a no-go.
- Run alone on every pair (`elementOnly`, for comparison only), the element merge turns every S pair into a told peer win: 21/21, 35/35, 21/21.
- **(corrected)** Different-element pairs: the reported "0 / 17 / 2 misplaced" is the wrong evidence. Many of those rows are only the build re-routing a flow between two shapes that both sides moved, and about 9 of the 27 changed gateway rows are improvements. The real regressions are 13 gateway rows that ourHost refused, where Way 1 loses the peer's value:
  - In 5 rows the peer's value is dropped outright: one event move and four flow-label moves.
  - In 3 rows the page wins a waypoint clash.
  - In 5 rows the waypoint list is neither side's.
- Lanes, append/append: in 2 rows the page's appended task loses its DI. The notice names the participant, not the task.

Way 2 notes:
- Every D miss is a local documentation, extension or extensionItem edit. These are outside the five replayable kinds, so the whole window becomes not replayable. Every D pair whose local edit is one of the five kinds is kept: 12/12, 13/13, 12/12 on tasks and 20/20, 38/38, 20/20 on events, gateways and flows.
- **(corrected)** "Way 2's scope cannot reach 90 %" is overstated. The plan keeps today's line merge for every kind outside the five. Pair by pair, ourHost keeps exactly the D pairs that pageReplay misses. Their union would be 16/16, 18/18, 16/16 on tasks and 21/22, 38/42, 21/22 on events. This is an inference only. The composite (line merge first, replay on refusal) was not measured. The merge-host pairs run is invalid: the page strategy's direct `importXML` gives the host a wrong base (peerChangeCrossingSim.browser.spec.ts:1711-1713 against hostDocument.ts:124-130).
- **(inference, not measured)** The composite would keep the line merge's S mixed values (7 / 9 / 7), because the line merge accepts doc/doc and waypoint/waypoint pairs before any replay runs.
- **(corrected)** S: under the drop host every row carries the host's drop notice, so the check "each told" cannot fail. The page's own `localEdit` notice appears on 17 / 29 / 17 pairs. The other 4 / 6 / 4 pairs are doc/doc pairs, which cannot be replayed, and the host's notice is the correct one there.
- **(corrected)** Different-element: all the regressions are kinds that cannot be replayed (append, documentation, extension), and the drop host dropped them with a notice. Of the 232 / 577 / 229 misplaced rows, 24 / 40 / 21 are replayable kinds where the replay applied. They are mostly a correct re-layout of a flow between two moved ends. The comparison also mixes host modes: ourHost merges, pageReplay drops.
- Replay outcomes: alreadyThere 0 and threw 0 on every model. On the gateway model, a page labelMove is dropped (with a notice) against the peer's rename, attribute or documentation edit of the same element, because the peer's export re-positions the label.

### Q2. What does a crossing cost at 500 and 2000 nodes, and what does it block?

Both benches ran 2 warm-ups and 15 timed runs, under the soak lock, on a machine with load 2-6. "p95" is nearest rank over 15 runs, which is the slowest run. **(corrected)** Way 2's file says 17 runs; the statistics cover 15.

| Measure | Frozen line (go / no-go) | Way 1 (host merge incl. gate) | Way 2 (page) |
|---|---|---|---|
| Way 1 p95, 500 nodes | at most 300 ms / above 600 ms after #2730 B4 | 535-3532 ms. 3532 is one outlier run, never repeated; the steady D p95 is about 732 ms. Medians 498-695 ms | n/a |
| Way 1 p95, 2000 nodes | at most 1000 ms / above 2000 ms | 2420-3690 ms; D medians 2566-2925 ms. The merge never yields to the event loop | n/a |
| Way 2 longest task (import + replay + export), 500 nodes | at most 150 ms / above | n/a | Median 116-118 ms, p95 139-145 ms over 3 runs |
| Way 2 longest task, 2000 nodes | at most 500 ms / above | n/a | Median 448-483 ms. p95 478 / 509 / 529 ms in runs 3 / 1 / 2. Reload + export without a replay already reaches 490-501 ms p95 in runs 1-2 |
| Way 2 replay alone, 500 nodes, one step | at most 20 ms median / above 50 ms | n/a | 2.3-2.4 ms. This times the root command only, for a rename only |
| Way 2 re-crossings per replayed edit (timed, 500 nodes) | at most 0.1 / above 0.3 | not run (online Way 1 not built) | Drop host: 0.189 (7 of 37). Merge host: 0.000 (0 of 22) |
| **Verdict** | | 500: misses go; the no-go line was not measured, because B4 is not built (computed estimate after B4: 600-650 ms). 2000: **no-go** | 500 and replay alone: go. 2000: **(corrected)** a miss in 2 of 3 runs. The line has no "between": the median is under it, p95 is over it in 2 of 3 runs. Re-crossings: drop host between, merge host go |

- Way 1: B4 removes only 5 of the 19 document parses. Parses are 43 % of the merge time. No fix with a known size brings 2000 nodes under 2000 ms.
- Way 2: the 2000-node miss is the full import, not the replay. The named fix is #2989's patch instead of the full import.
- Way 2 timed runs: n4-P3s, small and 500 nodes, seeds 0-9, renames only. Across all 40 runs there were 0 silent local losses, 0 peer losses and 0 misplaced elements.
- Accept latency at 500 nodes (p50 / p90 / max): drop host 45 / 275 / 973 ms, merge host 46 / 62 / 221 ms.
- The re-crossing rate under the drop host rests on 37 edits, so its interval spans both lines.

### Q3. Does every result open without a warning?

| Check | Frozen line | Way 1 (on rows ourHost refused) | Way 2 (every row) |
|---|---|---|---|
| Well-formed, drawn, new import warnings | 100 %, 100 %, 0 | 0 not well-formed, 0 not drawn, 0 warnings (21 / 86 / 23 rows) | 841 / 2209 / 841 well-formed and drawn, 0 warnings |
| Edges touch, labels near | 100 % | 100 % on Way 1's own rows. The 5/7/5 broken edges and 0/2/0 far labels come from the line merge, and today has the same counts | 100 % |
| Churn outside the merged elements | 0 (a Way 1 criterion) | Non-zero on 1 / 6 / 9 rows; which lines was not traced | 3 / 9 / 2 rows, one line each: a flow that a replayed move re-lays |
| **Verdict** | no-go: any new warning or broken edge | between (misses go only on churn) | go |

### Q4. How much changes outside the way's own place?

| Check | Frozen line | Way 1 | Way 2 (counterpart) |
|---|---|---|---|
| Lines changed | 0 in `decide/` and `project/`, at most 10 export lines, specs unchanged and green / Way 2: 0 lines outside `packages/bpmn-modeler/src/kernel` | 3 export lines in `libs/bpmn-merge/src/index.ts`. 0 lines in decide, project and bpmn-diff. bpmn-merge: 95 files, 2803 tests green; bpmn-diff: 18 files, 411 tests green | 0 production lines outside the kernel; the kernel gets +752 / −6 |
| **Verdict** | | go | go. This holds only because the loss rides on existing report kinds. The "applied through" acknowledgement and a silent host are not built |

### Q5. Can an undo of the own change survive a peer's change?

| Check | Frozen line (go / no-go) | Way 1b (undo as a revert merge on the host) | Way 2 (undo of a replayed step) |
|---|---|---|---|
| Reverted peers | 0 / any | 0 | 0 in 2637 applied replays |
| Applied | Way 1b: at least 80 % of D undos. Way 2: 100 % restore the peer's state | D 32/32, 46/46, 32/32. On lanes, the gate refuses 4 other undos: the line merge wrote text that is not well-formed | 2637/2637 restore the peer's state (1985 byte-equal). Redo returns to the replay's text 100 % of the time. D 32/32, 51/51, 32/32 |
| Time | Way 1b: p95 at most 300 ms at 500 nodes | 701-704 ms at 500 nodes; 2937-2956 ms at 2000 nodes | n/a (one command) |
| **Verdict** | | between: no revert, but too slow | go |

- Way 1b: the element merge alone would revert a peer on 3 / 4 / 2 move/append rows. Way 1 avoids this only because the line merge runs first.
- Way 1b: on the generator's one-line serialisation every undo is refused (`lineBound`).
- Way 2: after both Ctrl+Z presses, the hint "Undo history was reset by a change made outside this editor." shows in 100 % of the probes. Nothing was reset, so the hint is wrong. **(corrected)** The results claimed the first Ctrl+Z stays quiet. That was not measured: the probe counts hints across both undos together.

### Hard gates

| Gate | Way 1 | Way 2 |
|---|---|---|
| 0 silent loss | **Fails.** It inherits the line merge's mixed values, all without a notice: S 7 / 9 / 7, plus adjacent waypoint lists on 18 / 14 / 18 rows. **(corrected)** The 13 gateway rows where the peer loses a value tell the peer nothing. The page's notice says the peer won, and some notices name nothing that was lost | **(corrected)** Read strictly, it fails on two small groups. (1) Local label moves on 2 / 0 / 2 rows: the replay reports them as applied but they are lost, and the only notice is the host's drop notice, which is false everywhere else. (2) Peer label positions on 2 / 14 / 2 rows: bpmn-js's label behaviour re-sets them during the replay, with no notice. The earlier "5 / 18 / 5" overstated this. Its 3 / 4 / 3 move/append rows are correct re-layouts: today's line merge breaks exactly those edges |
| 0 reverted peers | **(corrected) Fails.** On gateway, for move Gateway_Approved (page) / move EndEvent_Rejected (peer), Way 1's write reverts the peer's move, and the notice says the peer won on Flow_5. ourHost refused this pair. The element merge alone gives the same row | Holds: 0 in 2637 undo probes and 0 peer losses in 40 timed runs |
| 0 new import warnings | Holds | Holds |
| Decided direction (no change to `decide`, no CRDT) | Holds | Holds |

### Verdicts

**Way 1 (merge on the host): no-go.** The audit left the verdict unchanged and corrected its reasons.
- Q1: D on events, gateways and flows is below 75 %. S keeps mixed values. On different-element pairs, the peer loses a value on 13 gateway rows.
- Q2: p95 is above 2000 ms at 2000 nodes, and the D medians alone are 2.6-2.9 s. The merge blocks the extension host for the whole time.
- **(corrected)** The element merge itself breaks the hard gates on reverted peers and silent loss, and its notices can mislead. The results file said only the line merge in front breaks them.
- It is not a conditional go, because Q1 misses go and no fix with a known size reaches go on Q2.
- What works: the per-property rule on tasks (100 % D), and, run alone, the "peer wins and is told" rule on S.

**Way 2 (apply again on the page), as planned (page only, drop host): no-go.** The verdict is unchanged.
- Q1: D on tasks is 75.0 / 72.2 / 75.0 %, below the 90 % no-go line.
- Q2 at 500 nodes, Q3, Q4 and Q5 are go. At 2000 nodes the full import sits on the 500 ms line.
- It is cheap: 2.3 ms per step at 500 nodes, and its undo never reverts a peer.
- **(corrected)** The silent peer-layout loss is a small strict-reading failure (2 / 14 / 2 label positions and 2 / 0 / 2 local label moves), not 5 / 18 / 5.
- **Still open:** Way 2 with the line merge in front, which is VS Code's real setup. The per-pair union suggests it could reach the D lines. It would still inherit the line merge's S mixed values unless the line merge stops mixing. Both points are inferences.

Not run in this spike:
- Way 1 stage two (the DI pre-pass and the #3009 fix) and the online Way 1 run.
- The composite run "line merge first, replay on refusal" in the pairs.
- Way 2 timed runs for moves, properties, resizes and waypoints, and timed runs at 2000 nodes.
- A repeat of the 500-node outlier for Way 1.
- The full coverage gates, repo lint, knip and fitness on either branch. The modeler-core coverage gate fails on the spike adapter.

### What only designIQ can answer

| Question | Why not us |
|---|---|
| Criterion 3 when our write is first (109 mixed names, 30 reverted peers) | Neither way runs then. Our write lands at the current revision. After that, Yjs merges characters in the room, or designIQ's binding lets the document win whole (D1, D2) |
| Element-level merging for everyone in a room (a shared element map, D4) | It needs their storage, a BPMN codec and a two-way VS Code lane. A same-property crossing there becomes a silent last-writer-wins |
| Whether a Way 1 or Way 2 result survives the room unchanged | The room may move again while our result is pushed, and then the character merge applies again |
| Way 2 inside designIQ's web app (Stage B) | `model-sync` would have to hand a crossing to the modeler instead of `mergedEdit`. That is a contract extension |
| D3, a pluggable BPMN merge in designIQ | This spike measured Way 1's merge at 2.4-3.7 s p95 at 2000 nodes, with no yield. In that form it is not a package to offer |

### Recommendation and follow-ups

Neither way passes as planned. The proposal is to carry Way 2 forward, but only behind one more measurement, and to drop Way 1's host element merge. Its cost and its peer revert have no fix of a known size. These issues are proposed only; none is filed.

Measure first:
1. **test(bpmn-webview): open the pairs' page text through the host so the merge-host pairs are valid.** The page strategy's direct `importXML` gives the host a wrong base, which loses 250 edits silently on the small model.
2. **spike: measure Way 2 with the line merge in front against the frozen Q1 lines.** Go or no-go for building Way 2. It reuses `spike-3037/way2-reapply`.

Bugs in today's product, found by the new per-property check (file them whatever is chosen):
3. **fix(shared): refuse a line merge that doubles a documentation or mixes two waypoint lists.** Today 7 / 9 / 7 same-property pairs end with a mixed value and no notice. This also gates Way 2 with the line merge in front.
4. **fix(shared): keep the edges touching after a line merge of move against append.** Today 5 / 7 / 5 merged texts have a flow that no longer touches its shape.
5. **fix(shared): the line merge writes a text that is not well-formed (extension against attribute).** Seen only in the spike's revert merge, on 4 lanes undo rows. Whether an ordinary crossing hits it was not traced. The gate catches it.
6. **fix(bpmn-diff): leave an empty `BPMNLabel` out of the canonical text (#3009).** About 5 lines, as planned.

Only if follow-up 2 is a go:
7. **feat(bpmn-modeler): replay committed local edits across a re-import.** The five kinds, from the spike's kernel code, with its ADR.
8. **feat(shared): an "applied through" sequence on `BpmnFileQuery`, and a window trimmed to it.** This ends the false page notices (139 of 205 local renames on the small model) and the ABA revert risk.
9. **fix(modeler-core): no drop notice for a stale write that the page replays.** False host notices: 18/18 on small, 37/37 at 500 nodes. Needed under the drop host (IntelliJ).
10. **fix(bpmn-modeler): replay a rename without moving the peer's label.** Pass the live label bounds, and judge label moves relative to their owner. This targets the 2 / 14 / 2 and 2 / 0 / 2 rows; its size was not estimated.
11. **fix(editor-chrome): count only the undo steps that did not come back as reset.** The hint shows in 100 % of the probes, wrongly.
12. **feat(modeler-types): a `localEdit` kind in `LOST_INPUT_EDITS`, with host wording.**
13. **perf(bpmn-modeler): apply a peer's change as a patch (#2989) instead of a full import.** The named fix for the 2000-node block.

</details>

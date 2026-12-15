<details>
<summary><b>Composite (2026-12-15): Way 2 behind today's line merge, replay only after a refusal: no-go</b></summary>

Measured on `spike-3037/way2-composite` at daec6fb58, with main 9d8db89be merged (#3152 and #3156 included). Spike code, never merged. The frozen lines are used unchanged. An audit re-ran the analysis. Where it corrected a number or a reason, this block uses the corrected version and marks it **(corrected)**.

How the composite runs:
- The host runs today's line merge and its gate.
- The page waits for the host's verdict on each of its syncs before it imports. No host sends such a verdict today; only the emulator does.
- The page replays its committed edits only when the host refused one of its syncs.

How it is measured:
- Today = `ourHost`: the line merge, then the gate, as on main. Before #3152 and #3156 the harness left the gate out. That version (`ourHostUngated`) still matches the earlier baseline on every pair.
- Proof: with the replay off, the page path ends where today ends on every pair (841 / 2209 / 841). Both refuse 64 / 178 / 66 pairs. Random ids are normalised, and the refusal is compared as yes or no.
- Models are small / gateway / lanes. Lanes has the same structure as small.

| Frozen line | Go / no-go | Today (ourHost on main) | Composite | Verdict |
|---|---|---|---|---|
| Both kept: different properties of a task | 100 % / below 90 % | 12/16, 14/18, 12/16 (75 / 78 / 75 %) | 16/16, 18/18, 16/16 (100 %) | go |
| Both kept: of an event, gateway or flow | at least 90 % / below 75 % | 8/22, 7/42, 8/22 (36 / 17 / 36 %) | 21/22, 38/42, 21/22 (95.5 / 90.5 / 95.5 %). Every miss is a local documentation edit against a peer rename: refused, not replayable, told. **(corrected)** Gateway passes by one pair. The go holds on the plan's D list only. With every same-element pair of two different properties counted (label move against rename, documentation or attribute; documentation against move): 37/46, 65/98, 37/46 (80 / 66 / 80 %); today 20/46, 16/98, 20/46 | go, on the plan's D list |
| Same property | the peer wins, with a notice, every time / any local win or mixed value | 21/21, 35/35, 21/21: the gate refuses every pair, host notice | 21/21, 35/35, 21/21 peer wins, each told; 0 local wins, 0 mixed (baseline before #3156: 7 / 9 / 7 mixed) | go, equal to today |
| Different elements | no change against today / any regression | reference | Small and lanes: no change. Gateway: 19 rows worse (9 mixed route lists, 2 local route wins, 8 peer label positions), 6 better. **(corrected)** "0 new misplaced" is only a yes/no match. On 21 of 23 misplaced gateway rows the composite misplaces another element than today: mostly the peer's layout, where today drops the local edit with a notice | **no-go** (gateway) |
| Way 1 host merge p95, 500 / 2000 | 300 / 1000 ms; 600 / 2000 ms | n/a | n/a: no element merge on the host | n/a |
| Way 2 longest task (import, replay, export), 500 / 2000 | 150 / 500 ms / above | import only | Not measured on this branch. Timed runs at 500: 104-120 ms, import only, because no replay ran. 2000 not run. For reference, `way2-reapply`'s bench: p95 139-145 ms at 500, 478-529 ms at 2000 | not measured |
| Way 2 replay of one edit at 500, median | 20 ms / 50 ms | n/a | Not rerun. 2.3-2.4 ms on `way2-reapply` (rename only) | not measured |
| Every result opens | no new warning, every edge and label in place / any new warning or broken edge | 0 warnings, 0 / 0 / 0 broken edges, 0 / 2 / 0 far labels | 0 new warnings, 0 / 0 / 0 broken edges (baseline 5 / 7 / 5, fixed by #3152), 0 / 2 / 0 far labels (move Task_Review x rename Flow_2, both orders, from the line merge) | between, equal to today |
| Git merge touched (Way 1) | nothing in `decide` and `project` / any change to `decide` | n/a | 0 lines in `libs/bpmn-merge`, `libs/bpmn-diff`, `libs/modeler-core`, `libs/shared`. Production lines only in the kernel (+762 / −6) | n/a |
| Undo after a peer's change | 0 reverted peers / any | n/a (no replay) | 0 reverted in 28 / 88 / 28 probes | go |

| Hard line | Today | Composite | Verdict |
|---|---|---|---|
| No silent loss | 18 / 14 / 18 mixed route lists without a notice (adjacent move/move, move/waypoint, waypoint/move). #3156 leaves them out on purpose | Line merge: the same 18 / 14 / 18. **(corrected)** Local: 2 / 0 / 2, not 0. A local label move of an end event against a peer's documentation or attribute edit: the page reports it applied, it is lost, and only the host's drop notice tells. **(corrected)** Peer: 2 / 14 / 2 label positions the replay re-sets, not 5 / 18 / 5. The other 3 / 4 / 3 are move x append rows where the replay re-routes the peer's new flow to keep it attached: a correct re-layout by #3037's reading. Gateway also: 2 local route wins, 9 mixed lists with a misleading notice | **fails** |
| No reverted peer | n/a | 0 of 28 / 88 / 28 | holds |
| No new warning | 0 | 0 | holds |
| Direction kept | | No change to `decide`, no CRDT. Needs a protocol addition (a verdict per page sync) | holds |

Not a frozen line, but in plan section 5: re-crossings per replayed edit at 500 (at most 0.1 / above 0.3). **Not measured.** The timed runs only rename, and the host refused 0 syncs at 500 in 10 seeds, so no replay ran.

Notices:
- After a replay that kept the edit, the host's drop notice is false: 26 / 88 / 26 rows, 17 / 35 / 17 of them D pairs.
- Timed runs on small: 5 refusals, 6 local losses, all told, 0 silent, 0 peer lost. **(corrected)** In 3 of the 5 refusals (seeds 3, 7, 9) the replay found an empty window. So 4 of the 6 losses were never attempted. The cause is not traced.

### Verdict: no-go

By plan section 5 "A way's verdict":
- A hard gate fails: silent loss. Part is today's (the line merge's 18 / 14 / 18 route mixes). Part is the replay's own: 2 / 0 / 2 local label moves, 2 / 14 / 2 peer label positions, and on gateway 2 local route wins and 9 misleading notices.
- Different elements is at its no-go line: 19 regressions on gateway.
- It is not a conditional go. That needs every hard gate to hold and Q1 at go. Q2 is also not measured.
- What it adds over today: both edits kept on D (tasks 75-78 % to 100 %, events 17-36 % to 90-95 %). Today loses these with a notice, not silently. S is equal: since #3156 today's gate gives every S pair to the peer with a notice.

What a conditional go would need. Nothing here is built.

| Item | What it closes | Size |
|---|---|---|
| A replay that does not re-lay the peer's layout: a rename with the live label bounds, label moves judged relative to their owner, no re-route of a flow whose route or label the peer changed (follow-up 10) | 2 / 14 / 2 peer labels, 2 / 0 / 2 local label moves, the 19 gateway regressions, the 9 misleading notices | not estimated |
| The gate also refuses a route mixed with a move of the flow's end | 18 / 14 / 18 untold mixes (today's too). Each new refusal hands a pair to the replay, so it depends on the row above | not estimated |
| The "applied through" acknowledgement on `BpmnFileQuery`, the window trimmed to it (follow-up 8) | false page notices, the ABA revert risk | emulator ~20 lines; product (protocol, kernel, four hosts) not estimated |
| The verdict wait: a verdict per page sync, the host holds its push until every sync is answered | a replay only after a real refusal. Without it the replay races a merge (the first composite run) | emulator 33 lines + 44 spec lines; product not estimated; its cost on a real host not measured |
| The window kept until every sync has a verdict | gated replays with an empty window (3 of 5 refusals on small) | not estimated; cause not traced |
| No host drop notice for a stale write the page replays (follow-up 9) | 26 / 88 / 26 false notices | not estimated |
| Documentation and extension edits as replay steps (an id-less child; list items by name) | the 1 / 4 / 1 D misses; the wider gateway set (65/98) | not estimated |
| Q2 measured: the block bench, timed moves or waypoints so the host refuses at 500, 2000 nodes; #2989's patch if 2000 misses | the three Q2 lines | #2989 prototype: 157-160 ms against 437-442 ms for the full import at 2000 |
| The kernel replay itself (follow-up 7) | | +762 production lines on the spike (plan estimate ~375) |

### Recommendation: stop the element level

- The composite fails a hard line and a no-go line. None of its fixes has a known size. The kernel alone is about 760 lines, plus a protocol change on all four hosts.
- Since #3152 and #3156, today's product meets S, and its D losses are told.
- Keep the spike branches as reference. Reopen only with a sized design for the replay's layout behaviour (follow-up 10) and the verdict protocol.
- If Way 2 is built anyway, the first issues are follow-up 10 (the layout re-lay), then one protocol issue with its ADR for the verdict per sync and "applied through", then follow-up 7 (the kernel replay).
- Bugs in today's product, proposed, not filed: the 18 / 14 / 18 adjacent route mixes without a notice; the far Flow_2 label on gateway (move Task_Review x rename Flow_2).

Not run or not checked:
- The block bench on this branch, timed runs at 2000 nodes, timed runs for moves, properties, resizes or waypoints.
- The cost of the verdict wait on a real host.
- The racing first composite (`pageReplayEveryImportBehindLineMerge`), not rerun.
- The full coverage gates, repo lint, knip, fitness, and the other bpmn-webview browser specs on the emulated host. Run: tsc (0 errors), eslint on the spec, the testing specs (144) and the four kernel specs (102).
- Whether the emulator's gate and the core gate agree outside the pairs.
- The core merge's retry under concurrent writes.

</details>

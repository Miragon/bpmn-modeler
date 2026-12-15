# Spike #3037: Way 2 behind today's line merge (the composite), rerun after #3152 and #3156

Branch `spike-3037/way2-composite` at **daec6fb58** (pushed), worktree <checkout of spike-3037/way2-composite>.
origin/main 9d8db89be merged (signed merge 3135037aa, no conflict). Main now has #3152 (the gate refuses a merge
that detaches a flow, `invalidMerge`) and #3156 (the gate refuses a merge that keeps two documentations of one element
or mixes two people's route edits of one flow, `sameProperty`; a route a side changed together with a move of the
flow's end is left out). The frozen lines of #3037 are used unchanged. Baseline: results-composite.md (main 27b0f1d,
corrected run c-logs/c2-*). Spike code, never merged. Logs and outputs: spike-3037/c3-logs/.

Commits on top of the baseline (signed, pushed):
- 3135037aa chore: merge origin/main into the way 2 composite branch
- daec6fb58 test(bpmn-webview): measure today's ourHost with the gate that refuses mixed and detaching merges

## What changed in the harness, and why

- **The stand-in gate's call site** in the pairs (`gate=` row field) now passes `{ base, ours, theirs }` (main changed
  `admitMergedBpmn` to the sides object, and the stand-in now calls `mixedBpmnProperties` and `flowsDetachedByMerge`,
  in the core gate's order). This was the only tsc error after the merge.
- **`ourHost` now stands for today on this main.** On main, the pairs' `ourHost` is "`mergeCrossingEdit` *before* the
  host's gate". Before #3152/#3156 that made no difference (the baseline's stand-in and core gate admitted every
  line-merge text). Now the gate refuses 12 / 16 / 12 texts the line merge produces, so the ungated strategy no longer
  is what VS Code does. `ourHost` now runs the line merge and then the stand-in gate (a refusal = a conflict row, as a
  line-merge refusal). The old strategy stays as **`ourHostUngated`**. This does not change a frozen line: the line
  says "no change against today", and this makes the measuring stick follow today's product. Checked both ways:
  - `ourHostUngated` reproduces the baseline's ourHost on **every** pair (841 / 2209 / 841 identical: outcome, lost,
    clash, edges, placement, labels; random ids normalised).
  - The proof below compares `pageLineMergeOnly` (the product's own `CrossingEditMerge` and `BpmnCrossingEditRules`)
    against the gated `ourHost` (the stand-in gate), so it also checks that the stand-in and the core gate agree.
- `coreCrossingEditMerge.ts` re-checked against the product: `CrossingEditMerge` changed one line (it passes `base`
  to `admitMerged`), the store methods it calls are unchanged and all provided by the wrapper; `BpmnCrossingEditRules`
  now runs `mixedBpmnProperties` and `flowsDetachedByMerge` before the parse. The wrapper imports both by relative
  path, so the composite runs the product code as on main. The refusal reason (`sameProperty`, `invalidMerge`) reaches
  the row's `host=` note through `refusedMerge`.

Checks after the merge and the change: `tsc --noEmit -p apps/bpmn-webview/tsconfig.spec.json` 0 errors (1 before the
fix), eslint on the spec clean, `vitest run --project bpmn-webview apps/bpmn-webview/src/testing/` 13 files / 144 tests
green, the four kernel specs (localEditStep, localEditHistory, lostEdit, localEditReplay.browser) 4 files / 102 tests
green (c3-logs/check-*.log).

## Runs

Pairs (no lock): spike-3037/c3-pairs-run.sh, five processes 16:21-16:49,
1708 s wall, load 1.8 at start, 4.5-5.9 at the end. Every process runs `ourHost`, `ourHostUngated` (and the other
offline strategies) on every pair; page strategies: small and lanes `pageReplayBehindLineMerge`, `pageLineMergeOnly`,
`pageReplay`; gateway one process each. All five `Test Files 1 passed`.

    J=c3-logs/pairs-all.jsonl
    command python3 composite-q1.py $J > c3-logs/pairs-all-composite.txt
    command python3 pairs-q1.py $J ourHost,ourHostUngated,pageReplayBehindLineMerge,pageLineMergeOnly,pageReplay > c3-logs/pairs-all-q1.txt
    command python3 different-vs-ourhost.py $J > c3-logs/pairs-all-different.txt
    command python3 different-vs-ourhost.py $J pageReplay > c3-logs/pairs-all-different-pagereplay.txt
    command python3 w2-replay-q1.py $J pageReplayBehindLineMerge > c3-logs/pairs-all-composite-replay.txt
    command python3 w2-replay-q1.py $J pageReplay > c3-logs/pairs-all-pagereplay-replay.txt

Timed (under the soak lock, taken 16:50:08 at load 3.84, released 17:11:23 at load 2.30):
spike-3037/c3-timed-run.sh (core merge, verdict wait, replay on refusal,
n4-P3s, small and 500, seeds 0-9) -> c3-logs/timed-composite-onrefusal.log and -summary.txt. `20 passed | 4 skipped`,
1275 s; `coreMerge=True` and `onRefusal True` in every seed.

## The proof (must hold before any composite number counts): holds

`pageLineMergeOnly` (core merge host, verdict wait, replay off) against the gated `ourHost`, pair by pair:

| Model | Pairs | Same lost + clash + refusal | Refused (ourHost / page host) | baseline refused | `baseWrong` / `firstSyncAt` / `openedDiffers` |
|---|---|---|---|---|---|
| small | 841 | **841** | 64 / 64 | 52 | 0 / 0 / 0 |
| gateway | 2209 | **2209** | 178 / 178 | 162 | 0 / 0 / 0 |
| lanes | 841 | **841** | 66 / 66 | 54 | 0 / 0 / 0 |

`hostDiffers` 2 / 1 / 2 as in the baseline (documentation x extension child order, same properties). With raw ids
836 / 2201 / 834 match; the rest differ only in random ids. Replay-on-refusal check of the composite: **0
violations** on all three (777 / 2031 / 775 merged rows with the gate skipped and the replay idle; 64 / 178 / 66
refused rows all gated to replay, 50 / 148 / 50 of them acted).

Where the rerun differs from the baseline: the composite, the proof and `ourHost` each differ from their baseline row
on exactly the pairs the new gate refuses (12 / 16 / 12); every other row is identical. Those pairs:

| Group (local x peer) | small / gateway / lanes | Today (gated ourHost) | Composite |
|---|---|---|---|
| documentation x documentation, same element (#3156) | 4 / 6 / 4 | refused `sameProperty`, peer wins, host notice | the same: not replayable, host notice; peer wins |
| waypoint x waypoint, same flow (#3156) | 3 / 3 / 3 | refused `sameProperty`, peer wins, host notice | replay drops the route with a page `localEdit` loss; peer wins |
| append x move of the appended-to element (#3152) | 2 / 3 / 2 | refused `invalidMerge`, local append lost, host notice | the same (append not replayable) |
| move x append on the moved element (#3152) | 3 / 4 / 3 | refused `invalidMerge`, local move lost, host notice | replay applies the move; the peer's new flow is re-laid to stay attached (edges touch). Counted strictly as a peer value changed, told to nobody, and the host's drop notice is false (see hard gates) |

## Q1 per frozen line

Models small / gateway / lanes. "Today" = gated `ourHost` on this main; "baseline" = results-composite.md.

| Frozen line (go / no-go) | Today (ourHost, this main) | pageReplay (drop host) | **Composite** | Composite in the baseline | Verdict |
|---|---|---|---|---|---|
| D tasks (100 % / below 90 %) | 12/16, 14/18, 12/16 (75 / 78 / 75 %) | 12/16, 13/18, 12/16 | **16/16, 18/18, 16/16 (100 %)** | same | **go** |
| D events, gateways, flows (at least 90 % / below 75 %) | 8/22, 7/42, 8/22 (36 / 17 / 36 %) | 20/22, 38/42, 20/22 | **21/22, 38/42, 21/22 (95.5 / 90.5 / 95.5 %)** | same | **go** (gateway on the line) |
| S: the peer wins, with a notice, every time (100 % / any local win or mixed value) | 21/21, 35/35, 21/21: every pair refused, host notice; 0 mixed (baseline today: 7 / 9 / 7 mixed) | 21/21, 35/35, 21/21 | **21/21, 35/35, 21/21 peer wins, each with a notice; 0 local wins, 0 mixed** | 14/21, 26/35, 14/21; 7 / 9 / 7 mixed, none told | **go** (was no-go) |
| Different elements (0 misplaced, no change against today / any regression) | reference | 208 / 529 / 206 rows lose a local edit today keeps; 232 / 577 / 229 misplaced, 232 / 554 / 227 new | properties: **0 / 19 / 0 changed for the worse, 0 / 6 / 0 improved**; misplaced 0 / 23 / 2, **0 new** (all misplaced today too), 0 / 4 / 0 fixed | identical rows | **no-go on gateway** (19 rows), unchanged |

S notices in the composite: a page `localEdit` loss on 17 / 29 / 17 pairs (rename, move, attribute, labelMove and
now waypoint/waypoint), the host's `sameProperty` drop notice on the 4 / 6 / 4 doc/doc pairs (not replayable; the
notice says the document's change was kept, which is true). Flow label/label 3/3, 5/5, 3/3 the same way.

D split by what the host did with the crossed sync, unchanged from the baseline: small and lanes D tasks 12 merged + 4
refused-and-replayed, D events 8 merged + 13 of 14 refused-and-replayed; gateway D tasks 14 + 4, D events 7 + 31 of
35. Every D miss (1 / 4 / 1) is a local documentation edit against a peer rename on an event or the gateway: the
line merge refuses (same start tag), documentation is not replayable, the host's drop notice tells the user.

Different elements, gateway, the 19 rows changed for the worse (same rows as the baseline; all are adjacent pairs
ourHost refuses today with the local edit lost and a notice):
- 9 mixed route lists (`waypoint[]=neither`): 6 move/move with both ends of a flow moved, 3 move against the peer's
  bend point on the flow the replayed move re-lays.
- 2 the local route wins a clash (move EndEvent_Rejected / Gateway_Approved x waypoint Flow_5).
- 8 the peer loses a label position: 4 a replayed move re-lays a flow whose label the peer moved, 4 a replayed rename
  or jobPriority on Gateway_Approved re-positions its label after the peer moved an adjacent task.
- In all 19 the only notice is the host's drop notice for the local edit, which is false (the replay kept it); the
  peer is told nothing. Neither #3152 nor #3156 touches these rows: the line merge refuses them as `sameLines` before
  the gate runs.

Today's own different-element rows did not change with the new gate: it refused no different-element pair on the
three models (all 12 / 16 / 12 new refusals are same-element pairs).

## Q3 (every composite row is a full text)

| Check | Composite small / gateway / lanes | Today (ourHost clean rows) | Composite in the baseline | Today in the baseline |
|---|---|---|---|---|
| well-formed / drawn / new import warnings | 841 / 2209 / 841, all drawn, 0 warnings | 0 warnings | same | same |
| edgesTouch=false | **0 / 0 / 0** | 0 / 0 / 0 | 5 / 7 / 5 | 5 / 7 / 5 |
| labelsNear=false | 0 / **2** / 0 | 0 / 2 / 0 | 0 / 2 / 0 | 0 / 2 / 0 |
| churn != 0 | 3 / 5 / 2 | 0 | 0 / 2 / 0 | 0 |
| stand-in gate != admitted | 0 / 0 / 0 | 0 | 0 | 0 |

- #3152 removed the broken edges: the line merge no longer writes a move against an append that detaches a flow.
- The 2 far labels on gateway are one pair in both orders (move Task_Review x rename Flow_2), made by the line merge
  (host merged, replay idle) and present today too.
- The new churn (3 / 3 / 2 rows) is the move-x-append rows: the replayed move re-lays the peer's new flow, one line
  each. Churn is not in the frozen Q3 line (it was a Way 1 criterion in the plan).
- Verdict: no new warning, no broken edge, so the no-go is not hit. The go line ("every edge and label in place")
  misses on the 2 gateway labels, which today misses identically. **Between** (equal to today).

## Hard gates (composite)

| Gate | small | gateway | lanes | Baseline (s / g / l) | Verdict |
|---|---|---|---|---|---|
| Silent local loss (a local property lost, no page loss and no host drop) | 0 | 0 | 0 | 0 / 0 / 0 | **holds** |
| Mixed value without a notice | **18** | **14** | **18** | 25 / 23 / 25 | **fails** (fewer). All are adjacent route mixes the line merge makes: move/move 6 / 4 / 6, move/waypoint 6 / 5 / 6, waypoint/move 6 / 5 / 6. The same rows today (ourHost and `pageLineMergeOnly`: 18 / 14 / 18). #3156 leaves out by design a route a side changed together with a move of the flow's end. The doc/doc and waypoint/waypoint mixes (4+3 / 6+3 / 4+3) are gone |
| Mixed value with a misleading notice (the replay's own) | 0 | 9 | 0 | 0 / 9 / 0 | fails on gateway, unchanged (the 6 move/move and 3 move/waypoint rows above) |
| Peer value lost, told to nobody | **5** | **18** (+ 2 clashes the local route wins) | **5** | 2 / 14 (+2) / 2 | **fails**. Sources: (a) the replay re-lays a peer's layout: label positions 2 / 14 / 2, as in the baseline: on small and lanes rename and jobPriority against a peer labelMove on the end event; on gateway the 8 adjacent (different-element) label rows above plus 6 same-element rows (rename x labelMove on StartEvent_Received, both end events and Gateway_Approved, jobPriority x labelMove on Gateway_Approved, waypoint x labelMove on Flow_5); (b) **new** 3 / 4 / 3: local move x peer append on the same element, which #3152 now refuses, so the replay runs and re-lays the peer's new flow to keep it attached. (b) is the layout bpmn-js would make for the move, but the peer's waypoints change and nobody is told |
| Reverted peers (undo probe on every pair with an applied replay and a non-empty stack) | 0 of 28 (all `undo=peer`) | 0 of 88 (74 `peer`, 14 `peerKept`) | 0 of 28 | 0 of 25 / 84 / 25 | **holds** (3 / 4 / 3 more probes: the move-x-append rows) |
| False host drop notice (the replay kept the edit, the host announced its drop) | 26 (D 17) | 88 (D 35) | 26 (D 17) | 23 / 84 / 23 (D 17 / 35 / 17) | wrong notice (follow-up 9); +3 / +4 / +3 from the move-x-append rows |
| Harness flags `baseWrong` / `firstSyncAt` / `openedDiffers` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 | 0 | |

Silent loss with every source named: line merge (18 / 14 / 18 mixed route lists, the same as today), replay re-lay
of a peer's layout (5 / 18 / 5, of them 3 / 4 / 3 new flow routes and the rest label positions; plus 2 local route
wins on gateway), and wrong notices (9 misleading on gateway mixes; the false drop notice on every applied replay).
No local edit is lost silently.

## Q2: timed runs (n4-P3s, renames only, seeds 0-9), as far as measured

| Run | local made / lost / silent | peer lost | crossings | syncs the host refused | gate: imports replayed / skipped | replay steps applied / dropped | replayed edits / re-crossings | wrong notices (host, page) | accept latency p50 median / p90 median / max (ms) | longest task per crossing, per-seed max (ms) |
|---|---|---|---|---|---|---|---|---|---|---|
| composite, small (now) | 205 / 6 / 0 | 0 | 10 | 5 (seeds 3, 6 x2, 7, 9) | 5 / 557 | 0 / 2 | **0 / 0** | 10 (0, 10; seed 6) | 24 / 28 / 43 | no task of 50 ms or more |
| composite, 500 (now) | 205 / 0 / 0 | 0 | 14 | **0** | 0 / 545 | 0 / 0 | **0 / 0** | 0 | 47 / 76 / 189 | 104-120 |
| composite, small (baseline) | 205 / 5 / 0 | 0 | 10 | 5 | 5 / 557 | 0 / 2 | 0 / 0 | 5 (0, 5) | 24 / 28 / 42 | none |
| composite, 500 (baseline) | 205 / 0 / 0 | 0 | 12 | 0 | 0 / 545 | 0 / 0 | 0 / 0 | 0 | 47 / 68 / 180 | 108-119 |

- **Re-crossings per replayed edit at 500 (frozen: at most 0.1 / above 0.3): not measured.** The host refused no sync
  at 500 in 10 seeds, so the replay never ran ("0.000" in the summary is the script's guard against 0 / 0). The
  timed runs only rename, and #3152/#3156 do not refuse renames, so the gate change could not make the replay run here.
- Small: all 6 losses visible (host drop notice), 0 silent, 0 peer lost, 0 misplaced. 6 local losses from 5 dropped
  syncs: seed 9 lost 2 edits with 1 dropped sync (both causes "sync dropped by the host"). The 10 wrong page notices
  (seed 6, baseline 5) are follow-up 8's cause: one dropped step's notice names renames the host had already
  accepted. Timing varies between runs, so the count moves with which syncs cross.
- Longest task per crossing at 500: 104-120 ms, import only (no replay ran). The frozen 150 / 500 ms line belongs to
  the block bench (import + replay + export), which was **not rerun**. Way 2 replay alone (20 / 50 ms line): **not
  rerun** (2.3-2.4 ms on way2-reapply).
- 2000 nodes: **not run**. The cost of the verdict wait (the host holds its push until the page's syncs are
  answered): **not measured**.

## Verdict of the composite against the frozen lines (after #3152 and #3156)

- Q1 D tasks: **go** (100 / 100 / 100 %), unchanged.
- Q1 D events, gateways, flows: **go** (95.5 / 90.5 / 95.5 %; gateway on the line), unchanged.
- Q1 S: **go** (was no-go). 21/21, 35/35, 21/21 peer wins, each with a notice, 0 mixed, 0 local wins. Note that
  today's product on this main passes S too, by refusing every S pair; the composite does not add to S.
- Q1 different elements: **no-go on gateway**, unchanged: 19 rows changed for the worse against today (9 mixed route
  lists, 2 local route wins, 8 peer label positions), none told to the peer. 0 new misplaced. No change on small and
  lanes.
- Q3: **between**, equal to today: 0 new warnings, 0 broken edges (was 5 / 7 / 5, fixed by #3152), 2 far labels on
  gateway that today has too.
- Hard gates: silent local loss **holds**; reverted peers **holds** (0 of 28 / 88 / 28); **silent loss in the strict
  reading still fails**: 18 / 14 / 18 mixed route lists (the line merge's, the same as today), 5 / 18 / 5 peer layout
  values changed by the replay (3 / 4 / 3 of them new: move x append, which #3152 now hands to the replay), 2 local
  route wins and 9 misleading notices on gateway.
- Q2: re-crossing rate **not measured** (no refusal at 500 in the renames-only timed runs); the 150 ms line not
  measured on this branch (import-only stretch 104-120 ms).
- Overall by the frozen rule ("go when the hard lines hold and both kept and cost meet go"): **not a go**. Both kept
  now meets go on D and S, but the different-element line misses on gateway, the strict silent-loss gate fails, and
  the cost line is not measured.

What would close the gaps (none built or measured here):
- Adjacent route mixes (18 / 14 / 18): the gate also refusing a route mixed with a move of the flow's end, or a
  re-layout rule for it (#3156 left these out on purpose).
- The replay's peer-layout changes: follow-up 10 (replay a rename without moving the peer's label, judge label moves
  relative to their owner), and not re-laying a flow whose waypoints or label the peer changed; for the new
  move-x-append rows, deciding whether a re-route to keep the peer's new flow attached counts as a peer loss.
- Notices: follow-ups 8 and 9 (applied-through, no false host drop notice after a replay that kept the edit).
- The verdict per page sync that the page waits for before it imports (a protocol addition no host has).
- A timed run that makes the host refuse at 500 (for example timed moves or waypoints) to measure re-crossings.

## Not run or not checked

- The block bench (Q2 longest task with replay, replay alone) on this branch; timed runs at 2000 nodes; timed runs for
  moves, properties, resizes and waypoints (the timed block supports renames only).
- The cost of the verdict wait on a real host; whether VS Code's real timing matches the emulator.
- `pageReplayEveryImportBehindLineMerge` (the racing first composite): not rerun.
- The core merge's retry path under concurrent writes (cannot happen in the pairs).
- The full `bpmn-webview` and `bpmn-modeler` coverage gates, repo lint, knip, fitness; the other bpmn-webview browser
  specs that drive the emulated host. Only the checks listed above ran.
- Whether the stand-in gate and the core gate agree outside the pairs: in the pairs they refuse the same 64 / 178 / 66
  pairs (the proof), nothing wider was checked.
- pageReplay (drop host) was rerun: D tasks 12/16, 13/18, 12/16; D events 20/22, 38/42, 20/22; S 21/21, 35/35, 21/21;
  different-element regressions 208 / 529 / 206 against today, identical to the baseline (the drop host does not use
  the gate).

## How to rerun after main moves

As in results-composite.md, with these scripts: c3-pairs-run.sh (five processes, writes c3-logs/pairs-*.log and
pairs-all.jsonl, about 30 min wall) and c3-timed-run.sh (takes and releases the soak lock). Before reading any
composite number, check in pairs-all-composite.txt that the proof reads 841 / 2209 / 841 and the replay-on-refusal
check shows 0 violations, and that `ourHostUngated` still equals the previous ourHost where the gate did not change.

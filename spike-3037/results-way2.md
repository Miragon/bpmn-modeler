# Spike #3037, Way 2 (W2): apply the local edit again on the page

Branch `spike-3037/way2-reapply` (pushed), from origin/main 2c2e685f0. Worktree
<checkout of spike-3037/way2-reapply>. HEAD 3b420040e. Commits (all signed):

- e5ca57079 feat(bpmn-modeler): apply committed local edits again across a re-import (spike #3037 way 2)
- 2ecd230e2 test(bpmn-modeler): rename through the properties panel across a re-import
- 3b420040e test(bpmn-modeler): bench the block of a crossing with a replayed edit

The harness branch (`spike-3037/harness`) is NOT merged into this branch; the pairs run
(Q1/Q3 on three models), the timed runs and the undo probe of section 4 were not part of this
task and were not run.

## What was built (plan section 3, items 1-5), all five kinds

Paths below are relative to `packages/bpmn-modeler/src/kernel/` on the branch.

| Item | File | Code lines (no blanks/comments) |
|---|---|---|
| 1. Step union + pure rule `localEditAcrossImport`, `recordsChange`, `moveDeltaOf`, loss + wording | domain/localEditStep.ts | 150 |
| 1b. Window rule (undo pops, redo pushes back, new edit ends redos, derived commands hold a slot, one opaque command makes the window unreplayable) | domain/localEditHistory.ts | 42 |
| 2. `localEdit` loss kind in the `LocalInputLoss` union and its report | domain/localInputLoss.ts (+3), domain/lostEdit.ts (+16) | ~19 |
| 3. Recorder (wraps execute/undo/redo at depth 1, reads before-values before execute, resets on `diagram.clear`) | service/localEditRecorder.ts | 186 |
| 3b. Value readers shared by recorder and replay | service/localEditValues.ts | 54 |
| 4. Replay, first `ImportCarryParticipant` | service/localEditReplay.ts | 121 |
| 5. Wiring | service/kernelSurface.ts:111-123, service/instanceWiring.ts:43,54 | ~10 |

`git diff --numstat origin/main -- packages/bpmn-modeler/src/kernel` without specs: +697 −6
(prettier-formatted, doc comments included). The plan estimated ~375 production lines; the build is
about 580 code lines without comments and blanks, about 1.5x the estimate. Specs: +1152 lines
(estimate ~200; the browser spec alone is 498 lines, mostly fixture texts and one test per case).

### The rule (domain/localEditStep.ts)

`localEditAcrossImport(step, live)` (localEditStep.ts:125-140): live equals the step's after-value →
`alreadyThere`; live equals before → `apply`; anything else → `drop` with a `localEdit` loss
`changed`; element missing → `gone`; failed re-import → `failed`. Values compared structurally
(points, bounds, ordered waypoint lists; exact numbers, no tolerance).

One addition over the plan: a move step of an external label carries `anchorBefore`, the owner's
position before the move (localEditStep.ts:30-33, 101-117). Before/after are shifted by how far the
owner moved in the re-imported diagram, so "peer moved the event (label carried along), I moved the
label" counts as different properties and both are kept. Without it, labelMove/move (a D pair in
section 5) would always drop. A flow's label has no anchor (localEditValues.ts:42-46) and is
compared absolutely: a peer waypoint change that moved a flow label drops a local move of that
label (not tested in the browser).

### Recorder (service/localEditRecorder.ts)

Whitelisted root commands (localEditRecorder.ts:93-132):

- `element.updateLabel` → label step on the label target (an external label's owner).
- `element.updateProperties` → one property step per key, only when every value is
  string/number/boolean/undefined and the key is not `id` or `di` (:44-65).
- `element.updateModdleProperties` only with `moddleElement === element.businessObject`. This is
  what the C7 panel issues for plain attributes, for example Job Priority
  (node_modules/bpmn-js-properties-panel/dist/index.esm.js:17574-17582).
- `elements.move` → one move step per top-level shape; not with `newHost`, `hints.attach` or a new
  parent (:67-90).
- `shape.resize` → bounds step; `connection.updateWaypoints` → waypoints step.
- `elements.alignToOrigin` → `derived` (takes an undo slot, no step).
- Any other root command → `opaque`: the whole window is not replayed, there is no loss from the
  page, and today's path (the host's line merge or drop with its notice) applies.

### Replay (service/localEditReplay.ts)

`keptWhileLocked = true`, so the editing lock's `endHeldInput` does not report committed edits as lost.
`capture()` takes the window (`recorder.take()`); `resume()` decides every step of one recorded edit,
then applies the applied steps as one command again (localEditReplay.ts:53-96, 98-141):
`updateLabel(el, text)` without `newBounds`, `updateProperties` grouped per element, `moveElements`
with the step's delta, `resizeShape`, `updateWaypoints`. A throw is reported through `reportError`.
The replay commands land on the fresh stack and are recorded again, so the next crossing's window
holds them. Steps the document already held are skipped and are not undoable.

### Loss report: no change outside the kernel

`LOST_INPUT_EDITS` lives in libs/modeler-types/src/surface/domain/pageEditLoss.ts:2 (outside the
kernel). To keep Q4's counterpart at 0 lines, a `localEdit` loss is reported as the input it was made
with (domain/lostEdit.ts `REPORTED_LOCAL_EDIT`): label → `labelEdit`, property → `panelInput`,
move/resize/waypoints → `gesture`. The warning line is its own, for example
`Dropped your rename of Task_1 to "Approve order": a peer changed that label`. A product adds
`localEdit` to `LOST_INPUT_EDITS` and its host wording (libs/modeler-types, libs/shared,
libs/modeler-core droppedEdit). This change is not built.

## Specs (test-first)

Red runs, before the implementation:

- Domain (stubs exporting the signatures):
  `corepack yarn test packages/bpmn-modeler/src/kernel/domain/localEditStep.spec.ts packages/bpmn-modeler/src/kernel/domain/localEditHistory.spec.ts`
  → `Test Files 2 failed (2); Tests 36 failed | 9 passed (45)`. The 9 that pass against stubs are
  the "apply" rows and "nothing edited".
  Saved: spike-3037/w2-red-domain.txt
- Report mapping (lostEdit.spec.ts, 5 new rows): `Tests 5 failed | 30 passed (35)`.
- Browser (spec written, no replay wired):
  `corepack yarn test packages/bpmn-modeler/src/kernel/service/localEditReplay.browser.spec.ts`
  → `Tests 16 failed | 5 passed (21)`.
  Saved: spike-3037/w2-red-browser.txt

Green: domain 45/45; `packages/bpmn-modeler/src/kernel/domain/` 461/461; browser 22/22.

Proof that the browser spec bites: with the participant commented out of kernelSurface.ts:114 →
`Tests 17 failed | 5 passed (22)` (the 5 that pass are the negative cases), then reverted.
Mutation testing: not run. packages/bpmn-modeler has no `test:mutation` script.

### Browser spec per kind (service/localEditReplay.browser.spec.ts)

Each case: local edit on the live modeler, then `reloadDiagram(peerText)`, where peerText is the
base text plus one peer change (a crossing: the host never held the local edit). Assertions read the
live element and `onEditLost`.

| Kind | Different property (both kept) | Same property (peer wins + localEdit loss) |
|---|---|---|
| Rename, real label editor (type + Enter) | Task_1 rename × peer jobPriority: both, export holds `name="Approve order" camunda:jobPriority="7"` | Task_1 rename × peer rename: peer's name, 1 report `labelEdit/outsideChange` with the warning |
| Rename of an event with an external label | EndEvent_1 rename × peer moved the event and its label: name kept, label stays at the peer's y (345) | (covered by the task row) |
| Rename, real properties panel Name field | Task_1 × peer jobPriority: both | not tested in the browser (rule as above) |
| Property, `updateProperties` | jobPriority × peer rename: both | jobPriority × peer jobPriority: peer's 7, loss |
| Property, `updateModdleProperties` on the business object (the C7 panel's path) | asyncBefore × peer rename: both | not tested in the browser |
| Move, shape | Task_1 move × peer rename: both | Task_1 move × peer move: peer's position, loss |
| Move, external label | label move × peer moved the event: label at peer owner + own offset (406, 355) | label move × peer label move: peer's, loss |
| Move, event (label follows) | event move × peer label move: event at own position, label at peer's label + own delta (406, 325) | n/a |
| Resize | Task_1 resize × peer rename: both | resize × peer resize: peer's bounds, loss |
| Waypoints | Flow_3 route × peer flow rename: both | route × peer re-route: peer's 4 points, loss |

Window cases: an opaque command in the window (createShape) → nothing replayed, no loss; an undone
edit is not replayed; a text the import guard rejects keeps the window (the next reload replays);
`loadDiagram` empties it; the host already holds the edit → nothing executed (`canUndo()` false);
undo after a replayed rename → the peer's state ("A" with the peer's priority 7), nothing more to undo.
That last case is one data point toward Q5 (undo of a replayed step restores the peer's state), not
the probe over the pairs.

### Workspace run

`corepack yarn workspace @miragon/bpmn-modeler test` (vitest with coverage and thresholds) →
exit 0, `Test Files 197 passed | 2 skipped (199); Tests 3337 passed | 1 expected fail | 8 skipped (3346)`.
Coverage: all files 97.37 % statements / 91.81 % branches; src/kernel/domain 99.36 / 96.93. Raw output:
spike-3037/w2-workspace-test-2.txt (first run, before the
panel spec and bench: w2-workspace-test-1.txt, same result with 3336 tests).
`corepack yarn workspace @miragon/bpmn-modeler typecheck`: clean. `corepack yarn eslint packages/bpmn-modeler/src/kernel`:
exit 0. `prettier --check`: clean after `--write`. Repo-wide `corepack yarn lint`: not run.

## Q4 counterpart: lines outside packages/bpmn-modeler/src/kernel

`git diff --stat origin/main -- . ':!packages/bpmn-modeler/src/kernel'` → one file:
`packages/bpmn-modeler/src/localEditReplayBlock.browser.spec.ts | 218 +` (the bench). There are 0 production
lines outside the kernel. This holds only because the loss is mapped to existing report kinds (above);
the product protocol change is not built.

## Q2: block bench (Way 2, page)

Spec: packages/bpmn-modeler/src/localEditReplayBlock.browser.spec.ts (beside importBlock.browser.spec.ts;
same generator scripts/perf/largeBpmnModel.mjs, same 2 warm-ups + 15 runs, same longtask observer
pattern with a 50 ms settle). Per run (untimed): `modeling.updateLabel(user_0_2, "Local n")`. Timed:
`reloadDiagram(peerText)`, where the peer text has user_0_2's previous name and a new
`camunda:jobPriority`, so one step applies and one is already there; then `exportDiagram()`. Every run
was checked: both values kept in 17/17 runs at both sizes. Baselines in the same session: reload only
and reload + export, where the peer holds the page's name (nothing to replay), plus export alone.
"Replay command" = the duration of the one root command that runs inside the reload (the replay's
`updateLabel`, including its re-render). The registry lookup and the rule are not inside that timer.

Command (both runs under the lock
`until mkdir $SPIKE_LOCK ...; rmdir` after):

    VITE_REPLAY_BLOCK=1 corepack yarn workspace @miragon/bpmn-modeler vitest run --project bpmn-modeler-browser --silent=false src/localEditReplayBlock.browser.spec.ts

Machine: the lock was held, but the load average was 5.09 at the start of run 1 and 3.50 / 3.26 around
run 2 (20 sessions logged in). The machine was not idle. Raw output:
spike-3037/w2-bench-run1.txt, w2-bench-run2.txt.

| Nodes | Measure (ms) | Run 1 median / p95 / max | Run 2 median / p95 / max |
|---|---|---|---|
| 500 | Longest task, reload + replay + export | 117 / 145 / 145 | 116 / 144 / 144 |
| 500 | Total, reload + replay + export | 117.4 / 145.9 | 116.8 / 144.4 |
| 500 | Reload only, no replay | 100.9 / 124.2 | 103.5 / 127.4 |
| 500 | Reload + export, no replay | 111.8 / 116.8 | 111.9 / 121.4 |
| 500 | Export alone (total; longest task 0, under 50 ms) | 28.3 / 30.9 | 29.8 / 32.1 |
| 500 | Replay command, one step | 2.3 / 2.6 | 2.3 / 2.7 |
| 2000 | Longest task, reload + replay + export | 483 / 529 / 529 | 460 / 509 / 509 |
| 2000 | Reload only, no replay | 421.8 / 453.4 | 412.4 / 440.1 |
| 2000 | Reload + export, no replay | 468.9 / 501.3 | 448.8 / 489.5 |
| 2000 | Export alone | 61.5 / 63.7 | 60.7 / 62.4 |
| 2000 | Replay command, one step | 8.9 / 10.7 | 8.7 / 10.6 |

Root commands per crossing during the reload: 1.0 at both sizes. The reload, replay and export run as
one long task: the longest task equals the total.

Against the frozen thresholds (section 5 Q2):

- **Longest task (import + replay + export), 500 nodes: at most 150 ms → met.** Median 116-117,
  p95 and max 144-145. The p95 is close to the line.
- **Longest task, 2000 nodes: at most 500 ms → met at the median (460-483), missed at p95/max
  (509-529).** The threshold does not name a statistic. Read strictly (every crossing at most
  500 ms), it is a miss. The miss does not come from the replay: reload + export without a replay is
  already at 469 / 501 (run 1) and 449 / 490 (run 2). The replay adds about 9-14 ms at the median, and
  the export about 37-61 ms. The named fix with a size is #2989's patch instead of the full import
  (plan, "Conditional go").
- **Replay alone, 500 nodes, one step: at most 20 ms median → met** (2.3 ms; no-go above 50).
- Re-crossings per replayed edit (timed, 500): not run (needs the harness's timed runs).

## What this does not cover (honest gaps)

- **ABA revert (criterion 4) is open in this branch.** The "applied through" acknowledgement is on the
  harness branch's emulated host. The kernel has no hook to trim the window to the syncs the host
  did not write: the window is all root commands since the last import, and the value rule alone
  re-applies x→y when a peer set y back to x. Not built: a kernel method to confirm steps through a
  sequence number.
- **False host notice.** In drop or merge mode the host still announces a dropped stale write while
  the page replays it (notes-reapply.md section 3). This is not handled here; it is a product
  follow-up.
- **Coverage is all-or-nothing per window.** One opaque root command (a create, a delete, a paste, a
  type change, any `properties-panel.multi-command-executor` edit such as C8 job priority or
  extension lists, an `updateModdleProperties` on a child object, a move that reparents or attaches)
  makes the whole window not replayed. Replaying the replayable steps around it is possible but was
  not built or measured.
- A property step with a `null` value reads as the text `"null"` (localEditValues.ts:57-58). This is not
  hit by the specs.
- Exact number comparison: a host or peer that rewrites coordinates (rounding) turns
  `alreadyThere` into `changed`. Not checked.
- A move re-lays attached flows against the peer's layout and can overwrite a peer waypoint edit on
  those flows (notes-reapply.md section 8). Not measured.
- Not checked: the sync after the replay going out at the new revision through OutboundSync in the
  webview; IntelliJ; `UndoHistoryReset` with replayed steps on the fresh stack; #2989's patch path.
- Section 4's undo probe, the page strategy and `pageRecipe` in the pairs, Q1/Q3 on three models, and
  the timed runs: not run (other tasks).

---

# Second half (W2, 2026-12-15): pairs, gate, timed runs, undo probe

Branch `spike-3037/way2-reapply`, worktree <checkout of spike-3037/way2-reapply>.
Commits on top of 3b420040e (all signed, pushed):

- b55878b4f chore(bpmn-webview): merge spike-3037/harness into the way 2 branch (merge of
  origin/spike-3037/harness f88426493, no conflict)
- c514c85ee test(bpmn-webview): measure the kernel's replay in the pairs, the timed runs and an undo probe

Every command below runs from the worktree root, prefixed with
`export PATH="$HOME/.nvm/versions/node/v22.23.2/bin:$PATH"; unset -f node corepack npm npx yarn 2>/dev/null; hash -r;`.
Raw logs: spike-3037/w2-logs/.

## What was added (before any number was seen)

- **Kernel, one diagnostic event** (packages/bpmn-modeler/src/kernel/service/localEditReplay.ts:29-47,
  :66-74, :96-126, :129-133): after each replay the participant fires `localEdit.replayed` with the outcome
  of every step (`applied` / `alreadyThere` / `dropped` / `threw`), or `notReplayable: <command>` when an
  opaque root command made the window unreplayable. `threw` = the replay command threw (the recovery
  rethrows, commandStackRecovery.ts:30-37). No behaviour change; own specs still 102/102 (gate below).
- **`pageReplay`** (apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts:1435; undo probe :1364-1432; timed `replay` block :852):
  `page.importXML(opened)` (a direct import: the recorder's window starts empty), the local edit on the
  live page, `page.receiveFromHost(peer.text)` (the host takes the peer's write ahead of the page's sync,
  so the sync crosses it; the kernel's `reloadDiagram` imports the peer text and the replay runs), wait for
  the replay event (1 s at most), export. Then wait until the host holds the page's text (3 s at most).
  The row's `page` note: `replay=<kind:outcome>`, `loss=<page loss reports>`, `hostDropped=<host drops>`,
  `madeDiffers` (the page's L text is not byte-equal to the harness's L text: only `append`, the
  random ids), `hostDiffers` (never seen).
  - One decision taken before the first run: a `labelMove` is made with `modeling.moveElements([label])`,
    the move tool's command, not the harness's `modeling.moveShape(label)`, which no user gesture issues
    and which the recorder treats as opaque. The resulting text is byte-equal to the harness's L text
    (no `madeDiffers` on any labelMove row).
- **Undo probe (Q5, plan section 4)**, inside `pageReplay` on every pair where a step was applied:
  `host.takeHistoryStep("undo")` (the VS Code key's path: EditorHistoryStepQuery -> editorActions),
  export, judged against the peer text: `peer` (byte-equal to P), `peerKept` (P's properties all held,
  the local edit gone: `propertyOutcomes(opened, opened, P, U).lost` empty and
  `propertyOutcomes(opened, L, opened, U).lost` not empty), `revertsPeer(<props>)`, `localStillThere`,
  `nothingUndone`, `threw` (a page error logged). Then a second undo on the then empty stack (does the
  page show the undo-history hint?), then redo: `replayed` (byte-equal to the replay's text), `bothKept`,
  `differs`, `nothingRedone`.
- **Timed runs**: a `replay` block in each `PEER_SIM_RESULT`: replay events, step outcomes,
  `replayedEdits` (distinct markers applied at least once), `reCrossings` = sum over markers of
  (times applied - 1), `reCrossingsPerReplayedEdit`, `noticedMarkers` (L markers in a host-dropped write
  the host text lacked, or in a page loss report), `wrongNotices` (of those, the ones in the final text:
  a notice a later replay made wrong), split into host and page.
- Scripts: spike-3037/w2-replay-q1.py (replay outcome per kind,
  D/S with notices, D misses, undo probe) beside H's pairs-q1.py.

## Day-2 gate (plan section 7): own specs on the five kinds

`corepack yarn test packages/bpmn-modeler/src/kernel/domain/localEditStep.spec.ts packages/bpmn-modeler/src/kernel/domain/localEditHistory.spec.ts packages/bpmn-modeler/src/kernel/domain/lostEdit.spec.ts packages/bpmn-modeler/src/kernel/service/localEditReplay.browser.spec.ts`
after the merge and the event: `Test Files 4 passed (4); Tests 102 passed (102)` (w2-logs/gate-specs.log).
**Gate passes**: Way 2 is buildable and passes its own specs on all five kinds (both outcomes per kind).

## Q1 and Q3: the pairs on three models

Commands (functional, no lock), all three models in one run each:

    VITE_PEER_SIM=1 VITE_PEER_SIM_ONLY='^pairs$' corepack yarn vitest run --project bpmn-webview-browser --silent=false apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts > w2-logs/pairs-all-drop.log 2>&1
    # same with VITE_PEER_SIM_PAIRS_HOST_MERGE=1 > w2-logs/pairs-all-merge.log
    command python3 pairs-q1.py w2-logs/pairs-all-drop.jsonl ourHost,pageReplay,pageRecipe   # -> w2-logs/pairs-all-drop-q1.txt
    command python3 w2-replay-q1.py w2-logs/pairs-all-drop.jsonl                             # -> w2-logs/pairs-all-drop-replay.txt

Drop host (the pairs' default): `4 passed`, 1559 s; page phase 262 s (small), 713 s (gateway), 268 s (lanes)
for pageReplay + pageRecipe. A first small-only run before the undo probe existed (w2-logs/pairs-small-drop.log)
gave the same Q1 numbers.

**Which run is the measurement.** The plan defines pageReplay as "make L on the live webview,
reloadDiagram(P.text), export": the host never merges, which is the drop host. That is the Q1/Q3 number below.
The merge host run (`VITE_PEER_SIM_PAIRS_HOST_MERGE=1`) is **not usable** as a measurement: a page strategy puts
`opened` on the page with a direct `importXML` the host never held, so the host merges the crossed sync against
the previous pair's text as base. Evidence: the same merge run with the replay participant commented out
(kernelSurface.ts:114, reverted after; w2-logs/pairs-small-merge-noreplay.log) loses 546 local edits on small,
250 of them with no notice and no host drop, and 23 peer properties; with the replay 195 / 88 / 32. Today's path
cannot lose 250 edits silently on a line merge, so the loss is the strategy's base, not the product (inferred, the
base was not printed). Its numbers are kept in w2-logs/pairs-all-merge-q1.txt and -replay.txt for the record only.

### Replay outcome per local kind (drop host, all pairs of each model; same-element pairs in brackets)

| Local kind | small | gateway | lanes |
|---|---|---|---|
| rename (label editor's command) | applied 112, dropped 4 (19 / 4) | applied 276, dropped 6 (29 / 6) | as small |
| attribute (`updateProperties` jobPriority) | applied 112, dropped 4 (19 / 4) | applied 276, dropped 6 (29 / 6) | as small |
| move | applied 112, dropped 4 (19 / 4) | applied 276, dropped 6 (29 / 6) | as small |
| labelMove (`moveElements([label])`) | applied 54, dropped 4 (7 / 4) | applied 255, dropped 27 (7 / 21) | as small |
| label (flow rename) | applied 84, dropped 3 (3 / 3) | applied 230, dropped 5 (7 / 5) | as small |
| waypoint | applied 78, dropped 9 (3 / 3) | applied 220, dropped 15 (7 / 5) | as small |
| documentation | notReplayable 116 | notReplayable 282 | as small |
| extension (new extensionElements) | notReplayable 58 | notReplayable 94 | as small |
| extensionItem (list item) | - | notReplayable 47 | - |
| append | notReplayable 87 | notReplayable 188 | as small |

`alreadyThere` 0 and `threw` 0 everywhere (in these pairs the host never holds L). Every `dropped` is a same-element
pair except waypoint against a peer's move of an adjacent node (6 / 10 / 6: the move re-lays the flow, so the local
route's before-value is gone) and, on the gateway model, labelMove of a flow label against a peer's move of an
adjacent node (6: the flow and its label moved). Each drop is `changed`, with a loss report. On the gateway model a `labelMove` is also dropped against a peer's rename,
attribute, documentation, waypoint or flow rename of the same element (21 same-element drops): the peer's edit
re-positions the external label in its exported text (label behaviour on update), so the exact-position rule reads
it as a peer change of the label. Not in D or S, but a user's label move lost (with a notice) to a peer's
unrelated property edit.

### Q1 sets (drop host), against the frozen lines

| Set | small | gateway | lanes | Go / no-go line | Verdict |
|---|---|---|---|---|---|
| D tasks, both kept | **12/16 (75.0 %)** | **13/18 (72.2 %)** | **12/16 (75.0 %)** | go 100 %, no-go below 90 % | **no-go** |
| D events, gateways, flows | 20/22 (90.9 %) | 38/42 (90.5 %) | 20/22 (90.9 %) | go at least 90 %, no-go below 75 % | go |
| S peer wins, each with a notice | 21/21, 21 notices (17 page `localEdit` losses, 4 host drops) | 35/35, 35 notices (29 / 6) | 21/21 (17 / 4) | 100 %, no local win, no mixed value | go |
| S label/label (flow rename) | 3/3, page loss | 5/5 | 3/3 | (printed apart) | go |
| Different-element: misplaced / regressions vs ourHost | **232 / 208** of 696 | **577 / 529** of 1972 | **229 / 206** of 696 | 0 misplaced, no change against ourHost | **no-go** (see below) |

Today's `ourHost` on the same rows: D tasks 75.0 / 77.8 / 75.0 %, D events etc. 36.4 / 16.7 / 36.4 %, S 14/21
(7 mixed), 26/35 (9 mixed), 14/21 (7 mixed). `pageRecipe` (upper bound): D 100 % everywhere, S 0 % (8/12/8 local
wins, 13/23/13 mixed), different-element misplaced 99 / 225 / 96.

Every D miss is a local edit outside the five kinds (w2-logs/pairs-all-drop-replay.txt, "D misses"): small and lanes
documentation/rename task 2, extension/rename task 2, documentation/rename event 2; gateway documentation/rename
task 2, extension/rename 2, extensionItem/rename 1, documentation/rename event 3 + gateway 1. The window is
`notReplayable` (an `element.updateProperties` with an object value), the host drops the crossed sync, the local edit
is lost with the host's notice. Every D pair whose local edit is one of the five kinds is kept: 12/12, 13/13,
12/12 on tasks, 20/20, 38/38, 20/20 on events, gateways and flows.

The different-element regressions are the same cause: small 208 = documentation 93, append 69, extension 46;
gateway 529 = documentation 245, append 163, extension 81, extensionItem 40; lanes 206 = 93 / 67 / 46. All
`notReplayable`, dropped by the drop host with its notice. They are not silent: on every
model, every pageReplay row that lost a local property got a page loss report or a host drop (0 silent local losses;
the count is in this file's command log below). A product keeps the line merge for those (plan section 3,
"Everything else keeps today's path"); that composite was not measurable here (merge host above).

**Peer properties lost by the replay (silent, drop host): 5 / 18 / 5 rows** (ourHost 0). All are layout:

- a replayed move re-lays the flow the peer appended to that node (`peer:<new flow>.di.waypoint[]`, move/append
  same element, 3 / 4 / 3);
- a replayed rename or attribute on an event or gateway re-positions the external label the peer moved
  (`peer:<id>.di.label`, rename/labelMove and attribute/labelMove same element, 2 / 5 / 2), and a replayed route
  re-lays the flow label the peer moved (waypoint/labelMove Flow_5, gateway 1);
- adjacent pairs on the gateway model (8): a replayed move of a node re-lays an adjacent flow whose label the peer
  moved (move/labelMove 4), and a replayed rename or attribute of Gateway_Approved re-positions its label after the
  peer moved an adjacent task (4).

The replay applies these through modeling, so bpmn-js's label and layout behaviours run on the peer's diagram;
no notice tells anyone. Read strictly, this breaks the hard gate "0 silent loss" for peer layout.

Command for the loss counts (inline python over w2-logs/pairs-all-{drop,merge}.jsonl, rows of `pageReplay`;
"silent local" = `lost` holds `local:` and the page note has `loss=0 hostDropped=0`):

| Run | small local lost / silent / peer lost | gateway | lanes |
|---|---|---|---|
| drop host, replay | 259 / 0 / 5 | 622 / 0 / 18 | 259 / 0 / 5 |
| merge host, replay (not a measurement) | 195 / 88 / 32 | 460 / 198 / 18 | 201 / 69 / 30 |
| merge host, replay commented out (small only) | 546 / 250 / 23 | - | - |

### Q3 (drop host, pageReplay, every row is a full text)

| Check | small (841) | gateway (2209) | lanes (841) | Line |
|---|---|---|---|---|
| well-formed | 841 | 2209 | 841 | 100 % |
| drawn / import warnings neither side had | all drawn / 0 | all / 0 | all / 0 | 0 new warnings |
| edges touch | 841 | 2209 | 841 | 100 % |
| labels near (20 px) | 841 | 2209 | 841 | 100 % |
| gate `admitMerged` | admitted 841 | 2209 | 841 | |
| churn != 0 | 3 | 9 | 2 | Way 1 criterion; for Way 2 informative |

**Q3: go.** The churn rows are each one line: the flow a replayed move or route re-lays (the peer-loss rows above).

## Q4 counterpart

`git diff --numstat 2c2e685f0 -- packages/bpmn-modeler/src/kernel` without specs: **+752 -6** (697 of the first
half + 55 for the outcome event). Outside the kernel, against the harness branch
(`git diff --stat origin/spike-3037/harness -- . ':!packages/bpmn-modeler/src/kernel'`): 2 test files only
(the pairs spec +205, the block bench +218). **0 production lines outside packages/bpmn-modeler/src/kernel: go.**
It holds only because the loss rides on the existing report kinds and the "applied through" acknowledgement and
the host's silent stale write are not built (both needed by a product, see Q5 and the gaps).

## Q5: undo probe (plan section 4), drop host

Every pair whose replay applied a step, on the live pairs page (w2-logs/pairs-all-drop-replay.txt, "undo probe"):

| Model | applied pairs | undo restores the peer's state (byte-equal P / P's properties, local gone) | reverts a peer | threw | redo back to the replay's text | hint after the empty undo |
|---|---|---|---|---|---|---|
| small | 552 (D 32, same other 38, different 482) | 552 (380 / 172) | 0 | 0 | 552 | 552 |
| gateway | 1533 (D 51, same other 57, different 1425) | 1533 (1225 / 308) | 0 | 0 | 1533 | 1533 |
| lanes | 552 | 552 (380 / 172) | 0 | 0 | 552 | 552 |

D pairs alone: small 32/32 (29 byte-equal), gateway 51/51 (48), lanes 32/32 (29). S pairs never apply (the replay
drops them), so the S share is 0 applied of 21 / 35 / 21. Not byte-equal (`peerKept`) is mostly a flow rename's
undo: P's properties all held, our label gone, the text differs (an emptied `BPMNLabel`, the #3009 shape; not traced
per row). **Q5 for Way 2: go (0 reverted peers in 2637 applied replays, 100 % restore the peer's state).**

`UndoHistoryReset` with replayed steps on the fresh stack: the host import counts as a reset (hadHistoryBefore and
importCompleted, undoHistoryReset.ts:33-43), the replayed step keeps the first Ctrl+Z quiet, and the second Ctrl+Z
on the empty stack shows "Undo history was reset by a change made outside this editor." in 100 % of the probes.
Here that text is wrong: the stack before the crossing held only L, which the replay put back and the user just
undid; nothing was reset. It is right only when a step was `alreadyThere` or dropped (it left the stack) or for
history older than the last import. A product needs the reset to count only steps that did not come back.

The merge-host run shows `revertsPeer` on 20 (small) / 0 / 20 (lanes) probes, all an extension the peer added on an
adjacent task: the host's merge against the wrong base (above) put it in the replay's base. Not counted.

## Q2: page block bench, run 3 (after the merge and the event)

The merge changed nothing under packages/bpmn-modeler; the outcome event is in the replay path, so the bench ran
once more, under the soak lock (taken 10:24:48, load average 2.91 / 3.27 / 3.71 at the start, 2.09 / 3.00 / 3.58
after; quieter than runs 1-2 at 3.3-5.1). Same command as runs 1-2:

    VITE_REPLAY_BLOCK=1 corepack yarn workspace @miragon/bpmn-modeler vitest run --project bpmn-modeler-browser --silent=false src/localEditReplayBlock.browser.spec.ts > w2-logs/bench-run3.log

| Nodes | Measure (ms) | Run 1 | Run 2 | Run 3 (median / p95 / max) |
|---|---|---|---|---|
| 500 | Longest task, reload + replay + export | 117 / 145 / 145 | 116 / 144 / 144 | 118 / 139 / 139 |
| 500 | Reload + export, no replay | 111.8 / 116.8 | 111.9 / 121.4 | 109.8 / 116.4 |
| 500 | Export alone | 28.3 / 30.9 | 29.8 / 32.1 | 22.5 / 31.8 |
| 500 | Replay command, one step | 2.3 / 2.6 | 2.3 / 2.7 | 2.4 / 4.3 |
| 2000 | Longest task, reload + replay + export | 483 / 529 / 529 | 460 / 509 / 509 | **448 / 478 / 478** |
| 2000 | Reload + export, no replay | 468.9 / 501.3 | 448.8 / 489.5 | 448.1 / 471.7 |
| 2000 | Export alone | 61.5 / 63.7 | 60.7 / 62.4 | 60.4 / 62.5 |
| 2000 | Replay command, one step | 8.9 / 10.7 | 8.7 / 10.6 | 8.0 / 8.9 |

Both values kept in 17/17 runs at both sizes, 1 root command per crossing.

Against the frozen lines: 500 nodes at most 150 ms: **go** in all three runs (max 139-145). Replay alone at most
20 ms median: **go** (2.3-2.4). 2000 nodes at most 500 ms: the median is below in all three runs (448-483), p95/max
below in run 3 only (478) and above in runs 1-2 (509-529). **Between**: it sits on the line and moves with machine
load; reload + export without any replay already reaches 490-501 at p95 in runs 1-2. The named fix is #2989's patch
instead of the full import.

## Q2: timed runs (n4-P3s, small and 500, seeds 0-9, 60 s each, rename only)

Under the soak lock (10:24:48 to 11:08:15, bench first; script
spike-3037/w2-timed-run.sh, driver log w2-logs/timed-driver.log). Load
average 6.21 / 5.10 / 4.27 after the drop runs, 3.71 / 3.76 / 3.69 after the merge runs.

    VITE_PEER_SIM=1 VITE_PEER_SIM_ONLY='^(small|medium500)-n4-P3s-ours$' VITE_PEER_SIM_SEEDS=0,1,2,3,4,5,6,7,8,9 [VITE_PEER_SIM_MERGE=0] \
      corepack yarn vitest run --project bpmn-webview-browser --silent=false apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts
    command python3 spike-3037/w2-timed-summary.py w2-logs/timed-{drop,merge}.log

Drop: `20 passed | 4 skipped`, 1284 s. Merge: `20 passed | 4 skipped`, 1276 s. Per-seed lines:
w2-logs/timed-drop-summary.txt, w2-logs/timed-merge-summary.txt.

| Host | Model | local made / lost / silent | peer lost | crossings | replay steps applied / alreadyThere / dropped | replayed edits / re-crossings (per replayed edit) | notices / wrong (host, page) | accept latency p50 median / p90 median / max (ms) | longest task per crossing, per-seed max (ms) |
|---|---|---|---|---|---|---|---|---|---|
| drop | small | 205 / 5 / 0 | 0 | 22 | 20 / 127 / 74 | 18 / 2 (**0.111**) | 154 / 149 (18, 139) | 24 / 49 / 445 | no task of 50 ms or more |
| drop | 500 | 205 / 0 / 0 | 0 | 35 | 44 / 199 / 1 | 37 / 7 (**0.189**) | 38 / 38 (37, 1) | 45 / 275 / 973 | 146-219 |
| merge | small | 205 / 5 / 0 | 0 | 9 | 5 / 129 / 72 | 5 / 0 (0.000) | 142 / 137 (0, 137) | 24 / 27 / 40 | no task of 50 ms or more |
| merge | 500 | 205 / 0 / 0 | 0 | 19 | 22 / 200 / 1 | 22 / 0 (**0.000**) | 1 / 1 (0, 1) | 46 / 62 / 221 | 118-154 |

Lost causes (all visible): small drop 5 = "sync dropped by the host" 4 + "sync sent while the peer text waited for its
import, dropped by the host" 1; small merge the same 5. 0 silent losses, 0 peer losses, 0 misplaced in all 40 runs.

Against the frozen line "re-crossings per replayed edit (timed, 500) at most 0.1, no-go above 0.3": **drop host 0.189
(7 of 37): between; merge host 0.000 (0 of 22): go.** With the drop host every replayed rename goes out as a new sync
that can cross the next peer write again; with the merge host the host merges that sync instead.

**Notices made wrong by a later replay**, two kinds:

1. *Host notices a replay made wrong* (the plan's "false host notice"): with the drop host every dropped sync whose
   edit the page then replayed: 18 of 18 on small, 37 of 37 at 500. The merge host merged those syncs: 0.
2. *Page notices that are wrong from the start*: on small 139 (drop) and 137 (merge) of the markers the page reported
   as `localEdit` losses are in the final text; at 500 1 per host mode. Cause (inferred from the rule and the run's
   peer edits, not traced per row): the window holds every root command since the last import, including renames
   the host already accepted. The timed peers append their marker to the current name, so a peer's rename on top
   of our accepted one leaves a live value that is neither our before nor our after, and the rule drops the step
   with "a peer changed that label", although our marker is in that label. On the small model (4 flow nodes) that
   happens all the time; at 500 nodes rarely. This is the same gap as the ABA revert: the kernel cannot trim the
   window to what the host has not applied ("applied through", not built in the kernel; the emulated host sends
   it). Here it shows as false warnings, not as a lost or reverted value (0 peer lost).

Longest task per crossing (500, timed): 146-219 ms per-seed maxima with the drop host, 118-154 with the merge host.
The block bench line (150 ms) is for import + replay + export; in the timed runs every import alone already shows a
longest task p50 of 136-153 ms (`longestTaskPerImportMs`, drop runs at 500), so these numbers carry the import's
draw, not the replay (replay command 2.3 ms in the bench). Informative; the bench is the Q2 number.

## Way 2 verdict (plan section 5 "A way's verdict")

| Gate / question | Result | Line |
|---|---|---|
| Hard: 0 silent loss | local edits: 0 silent (pairs, drop host, all three models; 40 timed runs). **Peer layout: 5 / 18 / 5 pairs** where the replay's modeling re-laid a label or flow the peer had moved, with no notice | **fails read strictly** (peer DI only) |
| Hard: 0 reverted peers | 0 in 2637 undo probes; 0 peer lost in 40 timed runs | holds |
| Hard: 0 new import warnings | 0 (Q3) | holds |
| Hard: decided direction kept | kernel only, no host merge change, no CRDT | holds |
| Q1 D tasks | 75.0 / 72.2 / 75.0 % | **no-go** (below 90 %) |
| Q1 D events, gateways, flows | 90.9 / 90.5 / 90.9 % | go (at least 90 %) |
| Q1 S | 100 % peer wins, each with a notice | go |
| Q1 different-element | 208 / 529 / 206 regressions vs ourHost, all non-replayable kinds the drop host dropped with a notice | **no-go as measured**; the line-merge composite could not be measured |
| Q2 longest task 500 / 2000 | 139-145 / 478-529 ms (p95-max over 3 runs) | go / between |
| Q2 replay alone 500 | 2.3-2.4 ms | go |
| Q2 re-crossings per replayed edit, 500 | drop 0.189, merge 0.000 | between / go |
| Q3 | all well-formed, drawn, 0 warnings, edges touch, labels near | go |
| Q4 counterpart | 0 production lines outside the kernel | go |
| Q5 | 100 % of applied replays undo to the peer's state, 0 reverts, redo back 100 % | go |
| Day-2 gate | own specs 102/102 on the five kinds | passes |

**Verdict: no-go** by the frozen rule: Q1's D on tasks is below its no-go line on all three models, and the
"0 silent loss" gate fails for peer layout. It is not a no-go for buildability or cost: the replay is cheap
(2.3 ms a step at 500), keeps every D pair whose local edit is one of the five kinds (12/12, 13/13, 12/12 tasks;
20/20, 38/38, 20/20 events etc.), gives the peer every S pair with a notice, and its undo never reverts a peer.

What the misses are, so a decision can weigh them (none of this was built or measured):

- **D tasks**: every miss is a local `documentation`, `extension` or `extensionItem` edit, outside the five kinds
  (the window becomes `notReplayable`). Covering them needs steps for an id-less child (documentation text) and
  for extension lists (by item name), i.e. per-property rules like Way 1's for those two shapes, or a line merge
  first on the host for whatever the page cannot replay (the plan's composite, not measurable with this harness).
- **Peer layout loss**: a replay through modeling runs bpmn-js's label and layout behaviours on the peer's diagram
  (updateLabel / updateProperties re-position an external label; a move re-lays the peer's new flow). Fix candidates:
  replay a rename with the live label bounds as `newBounds`, and re-route only flows neither side changed; size not
  estimated.
- **False notices**: needs the "applied through" acknowledgement in the kernel and on `BpmnFileQuery` (plan section 3
  item 6, user choice 5), and a host that stays silent on a stale write of a replaying page.
- **Undo-history hint**: shown after the replayed steps are undone although nothing was reset in these probes.

## Not done or not checked (second half)

- The composite "line merge first, replay on refusal" in the pairs: the merge-host pairs run is not a valid
  measurement (a page strategy's direct `importXML` gives the host a wrong base). A pairs page strategy that opens
  `opened` through the host (a host write, then the edit) would fix it; not built.
- `pageReplay` with the harness's `moveShape(label)` for labelMove (opaque to the recorder): not run; the strategy
  uses the move tool's `moveElements` (decided before the first run).
- The timed runs only rename (spec as the harness has it); move, property, resize and waypoint replays were not timed.
- 2000-node timed runs: not run (not in the plan's timed set).
- The full `bpmn-webview` and `bpmn-modeler` coverage gates, repo lint, knip, fitness after the merge: not run. Run:
  own specs (102/102), `tsc --noEmit -p apps/bpmn-webview/tsconfig.spec.json`, eslint on the changed spec,
  `corepack yarn workspace @miragon/bpmn-modeler typecheck` before the event change (clean).
- Whether the existing bpmn-webview browser specs that expect a dropped edit across an outside change still pass
  with the replay wired: not run.
- Mutation testing: not run (no `test:mutation` script in packages/bpmn-modeler).

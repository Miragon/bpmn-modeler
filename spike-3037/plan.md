# Spike #3037: prototype plan

Read on origin/main 2c2e685f0 (fetched 2026-12-14). Sources: #3037, #2008 ("After Stage A: the element level",
Results of 2026-12-14 evening), and the five readers' notes beside this file (`notes-merge-lib.md`,
`notes-reapply.md`, `notes-harness.md`, `notes-undo.md`, `notes-designiq.md`). Path:line refers to origin/main
unless a note is named. Nothing was built or run for this plan. "Not checked" marks what nobody looked at.

This plan covers #3037 only. #3127 (the user's other request) touches `libs/editor-chrome/src/host/adapter/in/undoKeyGuard.ts`
and the Deploy and Add-ons pages; it shares no file with the branches below and can run in parallel.

## 0. Fixed frame (decided 2026-12-10, not reopened)

- Merge per element id and property, the host is the authority. No OT of our own, no second CRDT; designIQ's
  `Y.Text` stays the transport (#3037 "Direction").
- `libs/bpmn-merge`'s `decide` gets no mode switch; Git keeps `decide` and `project` (#3037 "Rules for way 1").
- Same property: the peer wins and the user is told (criterion 3, #2008). Both ways keep this rule.
- Spike branches start from origin/main, are pushed as reference branches (an agent pushes before it returns) and
  are never merged. They may be deleted once the results are posted and follow-ups filed.

## 1. Branches and agents

| Branch (from origin/main 2c2e685f0) | Agent | Holds |
|---|---|---|
| `spike-3037/harness` | H | The shared measurement: per-property check, new pair kinds, three models, async strategy type, page-result slot, an "applied through" sequence and a long-task observer in the emulated host |
| `spike-3037/way1-host-merge` | W1 | Way 1 merge function, its specs, Node bench, host revert-merge undo bench; merges `spike-3037/harness` at the checkpoint |
| `spike-3037/way2-reapply` | W2 | Way 2 recorder and replay in the kernel, its specs, page block bench, undo probe; merges `spike-3037/harness` at the checkpoint |

W1 and W2 start on their prototype cores at once: neither core needs the harness. They merge the harness branch
(plain `git merge`, spike branches) at the end of day 1.

## 2. Way 1 prototype: merge on the host (`spike-3037/way1-host-merge`)

### What it implements

`mergeCrossingElements(sides: CrossingEditSides): Promise<CrossingEditMerge & { peerWon?: string[] }>`, the
types of libs/shared/src/textMerge/domain/crossingEdit.ts:6-13, 29-34, so the same function plugs into the pairs,
the emulated host and, in a product, behind a port beside `mergeCrossingEdit` in
libs/modeler-core/src/editorSession/service/CrossingEditMerge.ts:73 (hard-wired today).

1. It runs only where the line merge refuses (`sameLines`, crossingEdit.ts:33, 54): Way 1 = line merge first,
   element merge on refusal. This keeps today's merges byte for byte and limits the cost to same-element crossings
   (57 of 361 pairs, #2008 Results 2026-12-14 evening).
2. Calls `computeMerge` and `prepareMergeSources` with `{ base, current: theirs, incoming: ours }`
   (notes-merge-lib.md section 5: current = theirs, the frame and default layout side). A `MergeRefusal`
   (`mergeRefusalOf`, libs/bpmn-merge/src/index.ts:37) maps to the refusal `sameLines` (peer wins, today's notice).
3. Policy loop over `MergeDecisions.openConflicts` (libs/bpmn-merge/src/decide/domain/mergeDecisions.ts:118-123),
   at most 3 rounds:
   - `bothChanged`: per-property merge (step 4); on failure peer wins.
   - otherwise `pickWithRemoved(id, "current")` (mergeDecisions.ts:225-267), never plain `pick` (that is what left
     the assessment's restored task without its flows, buildNotes.ts:95-122); if blocked, `"incoming"`; if both
     are blocked, refuse.
   - records `peerWon` ids for the notice.
4. Per-property element merge (~100 lines): pick the side that changed structure (edge ends, host, lanes, parent;
   mergeDecisions.ts:329-331), else `current`; take the three texts of `sources.handMergeTexts.get(id)`; merge the
   start-tag attributes by name three-way, the body with `lineMergeOf` (libs/shared, crossingEdit.ts:3); canonicalise;
   hand to `acceptHandMerge(sources, decisions, id, side, text)` (index.ts:15). Refused or byte-different
   (acceptHandMerge.ts:232-255): unpick, peer wins.
5. `buildMerged(sources, decisions).xml` (index.ts:32), then the existing gate `BpmnCrossingEditRules.admitMerged`
   (libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/BpmnCrossingEditRules.ts:20-33).

Second stage, only if stage one passes the cost gate of section 5 Q2:

6. DI pre-pass (~150 lines, 3 more parses): for elements whose DI both sides changed, merge bounds, label bounds,
   waypoints and colours per property and write the merged DI into both theirs and ours before `computeMerge`
   (notes-merge-lib.md section 5.3; a post-pass breaks the build's flow re-routing). External-label rule: the
   renamer's label size, shifted by the mover's delta.
7. The #3009 fix in libs/bpmn-diff (`diagramLayouts`: leave an empty `BPMNLabel` out of the canonical text,
   libs/bpmn-diff/src/snapshot/domain/diagramLayout.ts:102-111), about 5 lines, on this branch only.

### Where

- Spike placement: `libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/BpmnElementMerge.ts`, beside
  `BpmnCrossingEditRules` (modeler-core already depends on `@miragon/bpmn-modeler-merge`,
  libs/modeler-core/package.json:15). The file imports only `@miragon/bpmn-modeler-merge` and
  `@miragon/bpmn-modeler-shared`.
- Browser use: the browser project resolves workspace aliases from tsconfig.base.json (vitest.shared.ts:13-21;
  alias tsconfig.base.json:49). libs/bpmn-merge production code has no `node:` import (git grep, only fixture
  matches). Whether it bundles in the browser project was not run: W1 checks this in the first hour. Fallback: the
  pairs spec dumps (base, L, P, kinds) per model to JSON behind `VITE_PEER_SIM_DUMP=1`, W1 merges in Node, and the
  browser re-imports the merged dump.
- 0 lines in `libs/bpmn-merge/src/decide` and `project`. At most one export (`handMergedVersionOf`,
  acceptHandMerge.ts:90-140) if lane or parent against property pairs must merge.

### Size (estimated, nothing written)

| Part | Lines |
|---|---|
| Orchestrator and policy | ~60 |
| Element property merger | ~100 |
| Specs (Vitest, on `crossingBpmnEdit.cases.json` rows that are `sameLines` today plus one row per new pair kind) | ~150 |
| Strategy entry in the pairs (async) | ~15 |
| Node bench at 500 and 2000 nodes (with the pure text helpers split out of peerEdits.ts, which imports bpmn-js at :1-2) | ~150 |
| Undo as revert merge, Node (section 4) | ~120 |
| Stage one total | ~600 |
| Stage two: DI pre-pass + #3009 | ~155 |
| Online run: async `HostDocument.merge` with the core's 3-attempt retry and a module Worker (only if Q2 passes) | ~150 |

## 3. Way 2 prototype: apply again on the page (`spike-3037/way2-reapply`)

### What it implements

Full re-import (no #2989), kernel only, no host or protocol change. Five kinds: rename (label editor), plain
properties (panel: string, number, boolean on an element with an id), move (shapes and external labels), resize,
waypoints. Everything else keeps today's path (line merge or drop, with its notice).

1. `packages/bpmn-modeler/src/kernel/domain/localEditStep.ts` (~90): the step union
   `{ kind, elementId, key?, before, after }` and the pure rule `localEditAcrossImport(step, live)`:
   live equals after: already there; live equals before: apply; else drop with a loss (`changed` or `gone`).
   This is the panel-input rule of `domain/panelInputAcrossImport.ts:65-90` applied to committed edits.
2. A `localEdit` loss kind and its line (~25).
3. `kernel/service/localEditRecorder.ts` (~140): wraps `execute`/`undo`/`redo` at depth 1, the seam of
   `commandStackRecovery.ts:24-41` (wired in instanceWiring.ts:47-50). It reads ids and before-values before
   `execute` (the root `elements.move` context holds only a delta, notes-reapply.md section 1), turns the five
   whitelisted root commands into steps, pops on undo, pushes back on redo, skips `elements.alignToOrigin`, and
   marks the window "not replayable" on any other root command. An import that does not go through
   `reloadDiagram` empties the window.
4. `kernel/service/localEditReplay.ts` (~110): an `ImportCarryParticipant` placed first in kernelSurface.ts:109-118
   (a replay command closes an open label editor, ADR editing-across-reimport.md:170-171). `capture()` takes the
   steps at `diagram.clear` (priority 2000, importCarry.ts:54-56); `resume()` drops all with a loss on a failed
   import, else decides per step and calls `modeling.updateLabel` (without `newBounds`), `updateProperties`,
   `moveElements`, `resizeShape`, `updateWaypoints`. The commands land on the fresh stack; the sync goes out after
   the import at the new revision (OutboundSync.ts:87-103).
5. Wiring (~8): kernelSurface.ts:109-118, instanceWiring.ts.
6. Emulated host (on the harness branch): an "applied through" sequence on each push, so the page replays only
   syncs the host did not write. This rules out the ABA revert in the measurement (notes-reapply.md section 3);
   a product needs the same field on `BpmnFileQuery` (libs/shared/src/protocol/domain/modeler.ts:104-175).

### Where

`packages/bpmn-modeler/src/kernel/{domain,service}`, beside the four carries. No change in libs/bpmn-diff,
libs/bpmn-merge, libs/modeler-core or libs/shared.

### Size (estimated)

| Part | Lines |
|---|---|
| Step rule, loss kind, recorder, replay, wiring | ~375 |
| Specs: the pure rule (table spec) and one browser spec per kind | ~200 (cut from ~300: the pure rule carries most) |
| Page strategy in the pairs (real kernel path, plus `pageRecipe` as upper bound) | ~80 |
| Block bench at 500 and 2000 (import + replay + export) beside importBlock.browser.spec.ts | ~80 |
| Undo probe (section 4) | ~60 |
| Total | ~795 |

A cut to rename, property and move (~250 production lines) still answers Q1; resize and waypoints come back only
if the cut passes.

## 4. The undo question (with #2990)

What is known: a kept bpmn-js stack reverts a peer (absolute `oldProperties`, relative move deltas;
UpdatePropertiesHandler.js:156-176, MoveShapeHandler.js:92-106; measured on #2989's branch). The host cannot catch
it, because the imported peer change is in the undo's base (notes-undo.md section 1). A full import clears the
stack (CommandStack.js:159-164). So:

- **Way 2 (W2, ~60 lines):** after a replay, Ctrl+Z on each replayed step. Expected: it restores the peer's value,
  because the command captured fresh before-values at replay. Count: undo restores the peer's value / reverts a
  peer / throws, then redo. Also check what `UndoHistoryReset` shows when the fresh stack is not empty
  (libs/editor-chrome/src/document/domain/undoHistoryReset.ts:33-43; not checked).
- **Way 1b (W1, ~120 lines, Node):** undo as a revert merge on the host: `merge(base = after_i, ours = before_i,
  theirs = current)` with `mergeCrossingEdit` and with `mergeCrossingElements`, over the same pairs (P edit
  applied after L). Count applied / refused / peer reverted, time at 500 and 2000.
- **Not in this spike (user choice 2):** a kept history across a peer's change through #2989's patch plus a
  guarded undo (notes-undo.md section 4, P1, ~350 lines). It needs the local branch `spike-2983/incremental-chain`
  (2 commits on ee7fe6ab2 of 2026-12-07, unpushed) rebased onto main.

## 5. Measurements per question, harness changes, go/no-go thresholds

All thresholds are proposals for the user to confirm before the runs.

### Harness changes (agent H, `spike-3037/harness`, ~380 lines)

| Change | Where | Lines |
|---|---|---|
| `propertyOutcomes(base, local, peer, merged) => { lost: string[]; clash: { id, property, winner }[] }`, per attribute, per id-less child held once (`documentation`, `dc:Bounds`, `BPMNLabel`), per list (waypoints ordered; `camunda:property` by name); DI joined to model ids via `bpmnElement`. Plus `labelsNearTheirShapes(xml)` beside `edgesTouchTheirShapes` | apps/bpmn-webview/src/testing/mergedModel.ts (reuses `ownContents`, `threeWayAllows` :180-184) | ~250 incl. spec |
| Pair kinds `documentation` (flow nodes), `attribute` (`camunda:jobPriority` set to the marker on activities; same start-tag line as `name`), `labelMove` (`moveShape(el.label, delta)` on named events, gateways, flows). Same-property controls come free (doc/doc, attribute/attribute, labelMove/labelMove). `extensionItem` only with a fixture that has a `camunda:properties` list | peerChangeCrossingSim.browser.spec.ts:1045 (`PairKind`), :1132-1142 (targets), :1167-1206 (`makeEdit`) | ~60 |
| The pairs run on three models: small, `GATEWAY_PAIRS_XML`, `LANES_PAIRS_XML` | spec :1110; apps/bpmn-webview/src/__fixtures__/pairModels.ts:10, 42 | ~20 |
| `MergeStrategy` may return a Promise; awaited at the two call sites | spec :163, :348, :1260 | ~15 |
| A page-result slot: per (L, P) a text computed on the live webview before `webview.dispose()` (spec :1230), fed into the pair loop as a whole-text hunk | spec | ~25 |
| Each pair row adds `lost=`, `clash=<winner>`, `labelsNear=`, `churn=` (`churnLines`, spec :284-300) | spec :1295-1321 | ~10 |
| Emulated host: "applied through" sequence per push; `crossingEdits: "drop"` already exists (hostDocument.ts:37-38, 122-124) | apps/bpmn-webview/src/testing/hostDocument.ts | ~20 |

`misplacedElements` (mergedModel.ts:89-133) stays as it is: it is Stage A's check. It passes a peer-wins result
(:126), so it cannot answer Q1. The line check `both=` (spec :1295) fails a correct element merge; it stays in the
rows for comparison and is not a criterion.

### Q1. Are both edits kept when two people change different properties of one element?

- **Run:** the pairs (`VITE_PEER_SIM=1`, `VITE_PEER_SIM_ONLY=pairs`) on three models, strategies `ourHost`
  (today, baseline), `elementMerge` (Way 1), `pageReplay` (Way 2, real kernel path: make L on the live webview,
  `reloadDiagram(P.text)`, export), `pageRecipe` (Way 2 upper bound).
- **Sets:** D = same-element pairs whose two edits touch different properties (rename/documentation,
  rename/attribute, rename/move on tasks, events and gateways, labelMove/move, flow label/waypoint,
  extension/rename). S = same-property pairs (rename/rename, move/move, doc/doc, attribute/attribute,
  labelMove/labelMove, waypoint/waypoint). Also the different-element pairs as a regression.
- **Report per strategy and kind:** both kept (`lost` empty), clash winner, misplaced, the replay outcome per kind
  for Way 2 (applied / already there / dropped / threw).

| Proposal | Go | No-go |
|---|---|---|
| D on tasks | 100 % both kept | below 90 % |
| D on events, gateways, flows (external labels) | at least 90 % | below 75 % |
| S | 100 % peer wins, each with a notice (Way 2: a `localEdit` loss) | any local win or a mixed value |
| Different-element pairs | 0 misplaced, no change against `ourHost` | any regression |

For Way 1, D on events and gateways is measured twice: stage one (expected to fail on external labels,
notes-merge-lib.md section 8) and, if built, stage two.

### Q2. What does a crossing cost at 500 and 2000 nodes, and what does it block?

- **Way 1, host (Node bench, W1):** per pair kind on the generator models (scripts/perf/largeBpmnModel.mjs:5-6),
  2 warm-ups and 15 runs like importBlock.browser.spec.ts:20-21: median, p95, longest synchronous stretch, parses
  per merge, plus the gate's parse. The page pays two imports per crossing, as today (p50 97 ms at 500, 322 ms at
  2000, #2008 Results).
- **Way 2, page (browser bench, W2):** import of the peer's text + replay + export, with the `longtask` observer
  of importBlock.browser.spec.ts:64-87; the export alone measured too (not checked today).
- **Timed runs:** Way 2 with `crossingEdits: "drop"` and with `"merge"` (line merge first, replay on refusal),
  n4-P3s, small and 500, seeds 0-9: lost, silent, re-crossings per replayed edit, accept latency, notices that a
  later replay made wrong. Way 1 online only if its bench passes. The timed runs only rename (spec :571-583), so
  they measure cost and feedback, not Q1.

Why the host threshold: with 3 peer writes per second at n4-P3s (spec :470-483) and the core's 3 attempts
(CrossingEditMerge.ts:18, 70-83), the share of merges that end `keptChanging` is about (1 - e^(-t))^3 for a merge
of t seconds (computed, Poisson; notes-harness.md section 2): 1.7 % at 0.3 s, 15 % at 0.75 s, 84 % at 2.9 s.

| Proposal | Go | No-go |
|---|---|---|
| Way 1 host merge p95 (incl. gate), 500 nodes | at most 300 ms | above 600 ms after sharing the duplicate parses (#2730 B4, 19 to 14) |
| Way 1 host merge p95, 2000 nodes | at most 1000 ms | above 2000 ms |
| Way 2 longest task (import + replay + export), 500 / 2000 | at most 150 / 500 ms (criterion 8) | above |
| Way 2 replay alone, 500 nodes, one step | at most 20 ms median | above 50 ms |
| Way 2 re-crossings per replayed edit (timed, 500) | at most 0.1 | above 0.3 |

Today's numbers (0.7-0.8 s at 500, 2.7-3.1 s at 2000, #3037 "What is known") are a no-go for Way 1 unless the
bench shows the time is mostly duplicate parses. W1 reports the split (parses, per-unit serialisation, layout
repairs), which nobody has measured.

### Q3. Is every result a BPMN file that opens without a warning?

- **Run:** every distinct merged text of Q1 through `importsInEditor` (spec :382-409) and the gate; `edgesTouch=`
  and `labelsNear=`; for Way 1 also `churn=` (lines changed outside the merged elements: `buildMerged` writes the
  whole file with `format: true`, buildMerged.ts:95).
- **Go:** 100 % well-formed, 0 import warnings neither side had, 100 % edges touch, 100 % labels near, churn 0 on
  our serialisation. **No-go:** any new warning or broken edge.

### Q4. How much of the Git merge changes for Way 1?

- **Measure:** `git diff --stat origin/main -- libs/bpmn-merge libs/bpmn-diff` on the W1 branch; `corepack yarn
  workspace @miragon/bpmn-modeler-merge test` and the modeler-core merge specs green without edits.
- **Go:** 0 lines in `decide/` and `project/`, at most 10 lines elsewhere in libs/bpmn-merge (exports), all 95 spec
  files unchanged and green. **No-go:** the policy needs any change to `decide` semantics or a flag
  (breaks the decided direction).
- Way 2's counterpart: 0 lines outside packages/bpmn-modeler/src/kernel.

### Q5. Can an undo of the own changes survive a peer's change?

- **Run:** section 4. Way 2 on all D and S pairs where the replay applied; Way 1b on the same pairs as text.
- **Go:** 0 reverted peers (criterion 9, hard). Way 2: undo of a replayed step restores the peer's state in 100 %
  of applied replays. Way 1b: at least 80 % of D undos applied, p95 at most 300 ms at 500 nodes (a key press).
  **No-go:** any reverted peer.
- What it cannot answer: history older than the last peer change. With a full import it is gone in both ways
  (documented by #2990); keeping it needs #2989 plus a guard (user choice 2).

### A way's verdict

- **Go:** every hard gate holds (0 silent loss, 0 reverted peers, 0 new import warnings, the decided direction
  kept) and Q1 and Q2 meet their go lines.
- **Conditional go:** the hard gates hold and Q1 meets go, Q2 misses with a named fix that has a size (for Way 1:
  shared parses; for Way 2: #2989's patch instead of the full import).
- **No-go:** a hard gate fails, Q1 is below its no-go line, or the way cannot be built in the timebox to pass its
  own specs on the five kinds.

## 6. What only designIQ can answer

| Question | Why not us | Evidence |
|---|---|---|
| Criterion 3 when we are first (109 mixed names, 30 reverted peers) | Neither way runs: our write lands at the current revision; Yjs merges characters in the room, or designIQ's binding lets the document win whole | notes-designiq.md sections 3-4; live-binding.ts:186-193, :265-279 (designIQ) |
| Whether the room gets element-level merging for everyone (a shared element map, D4) | Their storage, codec and a two-way VS Code lane for structured rooms; same-property becomes silent last-writer-wins | live.ts:14-29, ADR 0006 :209-216 (designIQ); experiment row 6 |
| Whether a Way 1 or Way 2 result survives the room unchanged | Yjs may move the room again while our merged text is pushed; the character merge then applies again | notes-designiq.md section 4 |
| Stage B: Way 2 inside designIQ's web app | `model-sync` would have to hand a crossing to the modeler instead of `mergedEdit`: a contract extension | model-sync.ts:511-527 (designIQ); contract hook not checked |
| D1-D3 (binding failure rule, whole-line writes with a canvas-write log, a pluggable BPMN merge) | Their code and release | notes-designiq.md section 5 |

We can measure, without a decision from designIQ: a real web canvas as the peer in the soak (not run), and, if the
user wants it, an offline D4 measurement (~200-300 lines, user choice 6).

## 7. Order of work and timebox

Timebox: 4 agent-days, hard stop at the end of day 4. Three agents in parallel.

| When | H (harness) | W1 (Way 1) | W2 (Way 2) |
|---|---|---|---|
| Day 1 | `propertyOutcomes` + spec, new kinds, three models, async strategy type, page-result slot. Pushes by the end of the day | Checks that libs/bpmn-merge loads in the browser project (else the dump fallback); orchestrator, policy, element property merger, specs | Step rule + table spec, recorder, replay participant, wiring, browser specs per kind |
| Checkpoint (end of day 1) | | merges `spike-3037/harness` | merges `spike-3037/harness` |
| Day 2 | "Applied through" sequence, long-task observer per crossing in the timed runs; supports W1 and W2 wiring | Strategy in the pairs; pairs on three models (Q1, Q3, Q4); Node bench (Q2) | Page strategy and `pageRecipe` in the pairs (Q1, Q3); block bench (Q2) |
| Gate (end of day 2) | | Q2 bench below the no-go line? Else stop Way 1 stage two and the online run | Own specs pass on the five kinds? Else no-go for buildability |
| Day 3 | Done; reviews the two branches' numbers against the thresholds | Revert-merge undo bench (Q5); stage two (DI pre-pass, #3009) only if the gate passed | Undo probe (Q5); timed runs drop/merge, small and 500, seeds 0-9 |
| Day 4 | | Online Way 1 timed run only if the gate passed | Rerun failures; replay outcome per kind |
| End of day 4 | One results block: go, conditional go or no-go per way with the numbers of section 5 | | |

Results go collapsed under "Results" in #3037's and #2008's descriptions, with a short change note as a comment
(the repository's issue convention). Follow-up issues for the chosen way; its ADR comes with the PR that builds it.
Worktrees and local branches are removed after; the pushed spike branches stay until the follow-ups name what they
reuse.

## 8. Choices for the user before building

1. **Size and timebox.** About 380 (harness) + 600 (Way 1 stage one) + 795 (Way 2) = about 1,800 lines of spike
   code, 4 agent-days; up to about 2,100 with Way 1's stage two and online run. Above the ~600-line mark, so it needs
   a go. Recommendation: go with the gates of section 7, which stop the Way 1 extras early.
2. **Undo across a kept history.** Recommendation: answer Q5 only for replayed steps and the host revert merge in
   this spike. Rebase `spike-2983/incremental-chain` and build the guarded undo only if Way 2 is a go, because both
   Way 2 and Way 1a need #2989 for that, and #2989 is not merged.
3. **#3009.** Recommendation: fix it on the Way 1 branch only, and file the 5-line product fix as its own small PR
   after the spike. It helps the Git merge too, but a product PR now widens the spike.
4. **Thresholds.** Recommendation: accept the proposals of section 5 as they are, or move them before the first
   run, never after it.
5. **Way 2 protocol.** Recommendation: emulate the "applied through" acknowledgement in the emulated host only; a
   change to `BpmnFileQuery` and a silent host on stale writes of a replaying page are follow-ups, counted as a cost
   of Way 2 in the verdict.
6. **D4 measurement for designIQ.** Recommendation: not in this timebox. Offer designIQ the experiment that is
   already run (designiq-yjs-experiment.mts) and the question, as #3037 says.

## Not checked

- Whether libs/bpmn-merge bundles and runs in the bpmn-webview browser project.
- Whether `camunda:jobPriority` is defined on every activity type of the three models.
- The export (`saveXML`) time at 2000 nodes, and whether `UndoHistoryReset` shows the hint with replayed steps on
  the fresh stack.
- How long the timed runs take at seeds 0-9 on this machine; the day-3 plan assumes they fit in a day.
- Whether designIQ's web canvas writes the empty `BPMNLabel` of #3009 (it uses bpmn-js 18.33.1 per #2008; its own
  fix of first-rename churn not checked).

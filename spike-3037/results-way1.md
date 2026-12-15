# Spike #3037, Way 1 (host merge): W1 results

Branch `spike-3037/way1-host-merge`, worktree <checkout of spike-3037/way1-host-merge>, from
origin/main 2c2e685f0. Never merged.

## 1. Does libs/bpmn-merge load in the bpmn-webview browser project?

Yes. `apps/bpmn-webview/src/composition/bpmnMergeLoads.browser.spec.ts` imports `@miragon/bpmn-modeler-merge`,
runs `computeMerge`, `prepareMergeSources`, `MergeDecisions.from`, `buildMerged` on `GATEWAY_PAIRS_XML` with two
renames of different elements in Chromium, and passes.

    cd apps/bpmn-webview && corepack yarn vitest run --project bpmn-webview-browser src/composition/bpmnMergeLoads.browser.spec.ts
    Test Files  1 passed (1); Tests 1 passed (1); Duration 1.16s

The dump fallback (`VITE_PEER_SIM_DUMP=1`) is not needed and was not built.

## 2. What was built (plan section 2, stage one, items 1-5)

All paths are in the worktree. Commits: ed432d824 (merge + specs), 9af8830d3 (bench).

| Part | File | Lines (wc -l, incl. doc comments) |
|---|---|---|
| Orchestrator + policy loop | libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/BpmnElementMerge.ts | 169 |
| Per-property element text merge (pure) | libs/modeler-core/src/modeler/bpmn/domain/elementTextMerge.ts | 136 |
| Policy rules (pure: structure side, page kept, layout clashes) | libs/modeler-core/src/modeler/bpmn/domain/crossingElementPolicy.ts | 97 |
| Specs: pure text merge | libs/modeler-core/src/modeler/bpmn/domain/elementTextMerge.spec.ts | 73 |
| Specs: table rows | libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/BpmnElementMerge.cases.spec.ts + domain/crossingBpmnElementMerge.cases.json | 144 + 386 (JSON) |
| Node bench (Q2) + churn check (Q3) | libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/BpmnElementMerge.cost.spec.ts | 369 |
| Browser load check | apps/bpmn-webview/src/composition/bpmnMergeLoads.browser.spec.ts | 18 |
| bpmn-merge exports | libs/bpmn-merge/src/index.ts | +3 -1 |

Production code about 400 lines with comments (plan estimate 160); the policy needed two rules the plan did not
name (below: "nothing of the page kept" and "layout clashes").

How it works (BpmnElementMerge.ts):

- `mergeCrossingEditByElement` (:49-54): `mergeCrossingEdit` first; only `sameLines` goes on to the element merge,
  so every other outcome stays byte for byte (asserted for the 16 non-`sameLines` rows of crossingBpmnEdit.cases.json).
- `mergeCrossingElements` (:62-126): `computeMerge` + `prepareMergeSources` with `{ base, current: theirs, incoming: ours }`;
  a `MergeRefusal` -> `sameLines` (fallback `unmergeableVersions`).
- Policy loop (:86-100), up to 3 rounds over `openConflicts`: `bothChanged` -> per-property merge; else (or when that
  fails) `pickWithRemoved(id, "current")`, then `"incoming"`, else `sameLines` (`undecidable`). Peer-won ids collected.
- Per-property merge (:139-169): side = `structureSideOf` (crossingElementPolicy.ts: the side that changed edge ends,
  host, process, parent, container or lanes; peer's when neither; none when both differently); the three texts of
  `sources.handMergeTexts`; `mergeElementTexts` (elementTextMerge.ts: start-tag attributes three-way by name, body by
  `mergeTextsByLine` with the crossing-edit options; a clash keeps the peer's value and names the property);
  canonicalised with `cutElementText(snapshotModdle, text, type, keepsInText(handMergeScopeOf(type)))`; then
  `acceptHandMerge`. Refused or thrown -> `unpick`, peer wins.
- Two rules added beyond the plan:
  1. `keepsPageChanges` (crossingElementPolicy.ts): when the resolution keeps nothing of the page (every page change
     lost to the peer), answer `sameLines` (today's notice), not a merged text equal to theirs. Without it a
     rename/rename comes out as `alreadyMerged`, i.e. a silent loss, because a hand merge whose text equals the
     peer's is taken back by `acceptHandMerge` (acceptHandMerge.ts:79-81). It also skips the build (4 parses) for
     same-property pairs.
  2. `layoutClashesOf`: an element whose drawing both changed differently (layout `bothChanged`, snapshot layouts
     differ) is added to `peerWon` when the peer's drawing is taken. When the page's drawing is taken it is reported
     as `pageWonLayout`. That happens through the Git merge's layout leader rule (mergeResult.ts:58-71: a side that
     moved more than half of the shapes leads): seen in a first draft of the event rows with one drawn shape, where
     the page's move made the page the leader and its drawing replaced the peer's renamed label silently. In a
     model with 3+ drawn shapes a single move never leads. Not fixable outside `decide` (no hook, notes-merge-lib
     section 5.3); a reverted-peer risk for tiny models and for a page that moves most shapes (a layout).
- `buildMerged` refusal -> `sameLines` (`buildRefused`). The gate is not inside the function; the specs and the
  bench call `BpmnCrossingEditRules.admitMerged` after it, as the core does (CrossingEditMerge.ts:73-74).

### Pins (BpmnElementMerge.cases.spec.ts, 31 tests green)

    cd libs/modeler-core && corepack yarn vitest run src/modeler/bpmn/adapter/out/crossingEdit/BpmnElementMerge.cases.spec.ts
    Tests  31 passed (31)
    corepack yarn vitest run src/modeler/bpmn/domain/elementTextMerge.spec.ts  ->  Tests 7 passed (7)
    corepack yarn workspace @miragon/bpmn-modeler-core typecheck  ->  clean

Rows of crossingBpmnEdit.cases.json that are `sameLines` today (3 of 19), Way 1's answer:

| Row | Way 1 |
|---|---|
| both renamed one task | `sameLines` (peer wins; nothingOfPageKept) |
| peer deleted a flow, page added a waypoint to it | `sameLines` (pickWithRemoved current; nothingOfPageKept) |
| both added extension elements to one task | `sameLines`: the bodies clash in the line merge of the body (two different first children of `extensionElements`), the peer's body wins. A per-child merge of `extensionElements` would keep both; not built (not in the plan) |

New rows, one per pair kind (crossingBpmnElementMerge.cases.json; every merged text passes the gate, `admitted`):

| Kind | Set | Way 1 | Both kept |
|---|---|---|---|
| rename / attribute (`camunda:jobPriority`, same start tag) | D | merged | yes |
| attribute / other attribute (`asyncBefore` / `jobPriority`) | D | merged | yes |
| rename / documentation added | D | merged | yes |
| reconnect (page, `targetRef`) / rename (peer) of one flow | D | merged, side incoming | yes |
| rename+documentation (page) / rename (peer) | mixed | merged, peerWon [A]: peer's name, page's documentation | per property |
| documentation / documentation | S | sameLines | peer wins |
| attribute / same attribute | S | sameLines | peer wins |
| delete (peer) / rename (page) | S | sameLines | peer wins |
| move / move (end event with label) | S | sameLines | peer wins |
| rename (peer) / move (page), end event, external label | D | sameLines: the label bounds are one drawing with the shape, the peer's whole DI wins, our move is lost | NO (stage-one miss, expected by the plan) |
| move (peer) / rename (page), end event, external label | D | merged, peerWon [End_1]: page's name, peer's move, label keeps the old label size | name + move yes, label size of the new name no |

A rename vs documentation *change* below the start tag is merged by the line merge already (not `sameLines`), so
Way 1 never runs on it; that row was dropped.

Churn on these rows: the build drops the table document's unused `dc`/`di` declarations and self-closes an empty
plane: 3 frame lines (1 with a drawn plane) differ from theirs (pinned as `frameLinesLost`). This is an artefact of
the table document (declares namespaces it does not use); on our serialisation of the 500/2000 models the churn is 0
lines outside the merged element (section 3).

Not built (by the task): stage two (DI pre-pass, #3009), the strategy in the pairs, the online run, the undo bench.
Lane/parent vs property pairs: not tested; they cannot merge without exporting `handMergedVersionOf` (the mover's
text equals base, so `handMergeTexts` holds none), so they fall to peer wins.

## 3. Q2: Node bench of Way 1 on the host (measured, under the soak lock)

Command (repository root of the worktree, commit 9af8830d3), run 2026-12-15 08:26:12-08:30:31 CET holding
`soak.lock`; load averages at start 5.60 4.61 3.99, at end 5.07 5.39 4.59 (the machine was not idle: 20 users,
other agents' processes; the lock only keeps other timed runs out):

    ELEMENT_MERGE_COST=1 corepack yarn vitest run --project modeler-core --silent=false \
      libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/BpmnElementMerge.cost.spec.ts -t "on the"

Raw output: spike-3037/w1-bench-raw.txt (one `ELEMENT_MERGE_COST {json}`
line per size and kind). Bench file: BpmnElementMerge.cost.spec.ts.

Set-up, fixed before the run: generator models `generateLargeC7Model(largeModelPresets[500|2000])` as written (one
line per element, as the existing BpmnCrossingEditRules.cost.spec.ts and the assessment used); target
`svc_<rows/2>_21` (a service task mid-model); edits by text (rename = `name`, attribute = `camunda:jobPriority="5"`
added to the start tag, documentation = a `bpmn:documentation` child after the start tag, move = shape `x` +30/+60).
Each kind: 2 warm-ups + 15 runs; one run = `mergeCrossingEditByElement` (line merge, then element merge), then the
gate `BpmnCrossingEditRules.admitMerged` when merged. p95 is nearest rank over 15 runs, i.e. the slowest run.
"Longest sync" = longest gap between two `setImmediate` turns during merge and gate. Parses = calls of
bpmn-moddle's `fromXML` (document vs single element); writes = `toXML` (per unit vs whole document); parse and
write times are the synchronous part of the call (moddle parses and writes inside the promise executor). Namespace
scans = bpmn-diff's saxen scans (`namespaceDeclarations`, `rootElementNamesOf`). Layout repairs =
`repairIntroducedSpots` wrapped by `vi.mock`.

| Nodes | Kind | Set | Outcome | Both kept | Median ms (merge+gate) | p95 ms | Merge median | Gate median | Longest sync median / max |
|---|---|---|---|---|---|---|---|---|---|
| 500 | rename/attribute | D | merged | yes | 695.2 | 3532.2 | 681.4 | 14.0 | 681.4 / 3481.5 |
| 500 | rename/documentation | D | merged | yes | 658.5 | 731.8 | 645.4 | 13.3 | 645.4 / 716.9 |
| 500 | rename/rename | S | sameLines (peer) | - | 498.2 | 535.4 | 498.2 | 0 | 498.2 / 535.4 |
| 500 | move/move | S | sameLines (peer) | - | 499.1 | 556.6 | 499.1 | 0 | 499.0 / 556.6 |
| 2000 | rename/attribute | D | merged | yes | 2986.7 | 3689.5 | 2924.6 | 61.1 | 2924.6 / 3627.8 |
| 2000 | rename/documentation | D | merged | yes | 2624.6 | 2947.2 | 2566.5 | 55.4 | 2566.4 / 2886.9 |
| 2000 | rename/rename | S | sameLines (peer) | - | 2259.5 | 2420.2 | 2259.5 | 0 | 2259.5 / 2420.2 |
| 2000 | move/move | S | sameLines (peer) | - | 2143.3 | 2974.3 | 2143.3 | 0 | 2143.3 / 2974.2 |

The 500-node rename/attribute p95 (3532 ms) is one outlier run (its mean split is inflated too); the run was not
repeated and the number stands as measured.

Per merge (counts are the same in every run of a kind):

| Kind | Document parses | + gate | Element parses | Unit writes (500 / 2000) | Document writes | Namespace scans |
|---|---|---|---|---|---|---|
| D kinds (merged) | 19 | 1 | 11 | 11 900 / 47 540 | 1 | 36 |
| rename/rename (no build) | 15 | 0 | 10 | 9 918 / 39 618 | 0 | 32 |
| move/move (no build) | 14 | 0 | 0 | 9 910 / 39 610 | 0 | 27 |

Split, mean ms per run (synchronous time in each part; `rest` = merge time minus the listed parts: classification,
snapshot canonicalisation, decisions, build assembly, checks):

| Nodes | Kind | Document parses | Unit writes | Document write | Namespace scans | Layout repairs | Element parses | Rest | Gate |
|---|---|---|---|---|---|---|---|---|---|
| 500 | rename/attribute | 409.0 | 103.0 | 17.2 | 89.7 | 7.6 | 0.4 | 319.1 | 17.0 |
| 500 | rename/documentation | 268.8 | 69.5 | 12.5 | 66.1 | 3.4 | 0.4 | 232.5 | 13.9 |
| 500 | rename/rename | 207.6 | 57.9 | 0 | 57.5 | 0 | 0.3 | 179.4 | 0 |
| 500 | move/move | 205.2 | 59.0 | 0 | 53.7 | 0 | 0 | 178.0 | 0 |
| 2000 | rename/attribute | 1220.9 | 341.4 | 60.9 | 281.4 | 14.8 | 0.5 | 1041.6 | 62.2 |
| 2000 | rename/documentation | 1111.0 | 284.8 | 58.8 | 262.0 | 13.2 | 0.5 | 937.4 | 57.6 |
| 2000 | rename/rename | 954.3 | 254.7 | 0 | 247.2 | 0 | 0.4 | 803.7 | 0 |
| 2000 | move/move | 928.1 | 265.7 | 0 | 231.0 | 0 | 0 | 809.2 | 0 |

Reading (2000, rename/documentation, the cleaner D row): document parses 43 % of the merge, `rest` 37 %, unit writes
11 %, namespace scans 10 %, layout repairs 0.5 %, hand merge (element parses) ~0 %. So the time is not "mostly
duplicate parses": parses are under half, and only 5 of the 19 are duplicates (#2730 B4).

Longest synchronous stretch = the whole merge in every run: the merge never yields to the event loop (all its
awaits resolve as microtasks). On the extension host one crossing blocks every extension for 0.5-0.7 s at 500 and
2.1-3.6 s at 2000.

Against the frozen thresholds (plan section 5 Q2):

| Line | Go | No-go | Measured p95 (incl. gate) | Verdict |
|---|---|---|---|---|
| 500 nodes | <= 300 ms | > 600 ms after sharing the duplicate parses (B4, 19 to 14) | D: 732-3532; S: 535-557 | **Miss of go.** No-go line is defined after B4, which is not built, so not measured. Estimate (computed, not measured): B4 removes 5 of 19 document parses (~14 ms each in the rename/documentation row, ~70 ms) and 2 of 6 snapshot runs (~23 ms of unit writes, plus their share of scans and rest), so the D p95 would land around 600-650 ms: at or above the no-go line |
| 2000 nodes | <= 1000 ms | > 2000 ms | D: 2947-3690; S: 2420-2974 | **No-go** (every kind above 2000 ms) |

Day-2 gate of plan section 7 ("Q2 bench below the no-go line? Else stop Way 1 stage two and the online run"): the
2000-node line is above the no-go in every kind, so by the plan stage two and the online run stop. This is for the
orchestrator to decide; not built here either way.

### Q3 at scale: churn on our own serialisation (functional, no timing)

Same bench file, test "churn on our own serialisation": base = the generator model parsed and written by
bpmn-moddle with the camunda descriptor, `format: true` (as our modeler saves). Lines of theirs missing in the merged
text (raw lines `ELEMENT_MERGE_CHURN` in w1-bench-raw.txt):

| Nodes | Kind | Outcome | Both kept | Churn lines | Which |
|---|---|---|---|---|---|
| 500 | rename/attribute | merged | yes | 1 | the merged task's own start tag |
| 500 | rename/documentation | merged | yes | 0 | - |
| 2000 | rename/attribute | merged | yes | 1 | the merged task's own start tag |
| 2000 | rename/documentation | merged | yes | 0 | - |

So 0 lines outside the merged element on our serialisation. On the generator's own one-line format the build
rewrites the whole file (churnLines 1490 at 500, 5960 at 2000 in the bench rows): a peer text that is not a moddle
fix point comes back reformatted everywhere (notes-merge-lib section 7).

## 4. Q4: changes in libs/bpmn-merge and libs/bpmn-diff

    git diff --stat origin/main -- libs/bpmn-merge libs/bpmn-diff
     libs/bpmn-merge/src/index.ts | 4 +++-
     1 file changed, 3 insertions(+), 1 deletion(-)

- 0 lines in `decide/` and `project/`; 0 in libs/bpmn-diff. 3 export lines in index.ts (`handMergeScopeOf`,
  `cutElementText`, `keepsInText`), needed to write the hand-merged text in the build's exact spelling
  (`asTheBuildWrites` refuses any other, acceptHandMerge.ts:232-255). Within "at most 10 lines (exports)".
- `corepack yarn workspace @miragon/bpmn-modeler-merge test`: Test Files 95 passed (95), Tests 2803 passed, coverage
  gate passed; no spec file changed.
- `corepack yarn workspace @miragon/bpmn-modeler-diff test`: Test Files 18 passed (18), Tests 411 passed.
- `corepack yarn workspace @miragon/bpmn-modeler-core test`: Test Files 361 passed | 2 skipped, Tests 7508 passed |
  1 expected fail | 7 skipped, but the coverage gate fails: "Coverage for statements (96.75%) does not meet
  **/adapter/** threshold (97%)" — the spike's adapter (BpmnElementMerge.ts fallbacks `undecidable`,
  `buildRefused`, `unmergeableVersions`, the thrown-text catch) is not covered. Spike code, not fixed.
- Q4 verdict: **go** (no change to `decide` semantics, no flag).

## 5. Not done / not checked

- Stage two (DI pre-pass with the external-label rule, #3009 fix): not built, by the task.
- Way 1 strategy in the pairs (Q1 on three models, Q3 import checks): not built (day 2, needs `spike-3037/harness`).
- Online timed run, revert-merge undo bench (Q5): not built.
- Lane/parent vs property pairs: not tested (would need `handMergedVersionOf` exported; they fall to peer wins).
- Two `extensionElements` children added by both sides: peer wins (body line merge); a per-child merge not built.
- The `pageWonLayout` case (layout leader overrides a peer's drawing) was seen only in a one-shape draft row; how
  often it occurs in the pairs: not checked.
- Bench repeat for the 500-node rename/attribute outlier: not run.

---

# Second half (W1, 2026-12-15 09:05-09:25)

Branch `spike-3037/way1-host-merge`. Commits: a0c5a25c5 (signed merge of `origin/spike-3037/harness` f88426493),
a317de43c (elementMerge in the pairs, undo bench, alreadyMerged fix). Logs in
spike-3037/w1-logs/. Analysis script
spike-3037/w1-pairs.py: its D and S sets are copied unchanged from
pairs-q1.py. It adds notice, silent-loss, peer-loss and Q5 tallies.

## 6. What was added

- Pairs strategies (apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts, `loadSimulation`):
  - `elementMerge` = `mergeCrossingEditByElement`: Way 1, which runs the line merge first and the element merge
    only on `sameLines`.
  - `elementOnly` = `mergeCrossingElements` on every pair. It is for comparison only and is not Way 1.
  - Both go through `notedCrossingStrategy`, which writes the row field `note`: the outcome kind, the fallback,
    `peerWon=`, `pageWonLayout=` and `handMerged=`.
- Q5 in the pairs (`undoVerdicts`): for each `elementMerge` row of a same-element pair whose crossing kept the
  page's edit (hunks non-empty, no `local:` loss, no clash the page lost), the page's edit is undone as a revert
  merge `{ base: L.text, ours: opened, theirs: merged }`. Three merges do it: `line` = mergeCrossingEdit, `way1` =
  mergeCrossingEditByElement and `element` = mergeCrossingElements.
  - Each undo is judged with `propertyOutcomes(L.text, opened, merged, undoResult)`:
    - peerReverted: a non-`local:` loss, or a clash the peer did not win.
    - applied: nothing lost.
    - partial: only `local:` losses.
  - The gate verdict is recorded too. The row field is `undo`.
- Node bench (BpmnElementMerge.cost.spec.ts, test "undo as a revert merge"): the same revert merge at 500 and
  2000 nodes, in the generator's serialisation and in ours. The kinds are rename/attribute and
  rename/documentation; the crossing is first merged by Way 1. 2 warm-ups and 15 runs; each run times merge plus
  gate.
- **A fix in the prototype after the first run** (BpmnElementMerge.ts, the `xml === versions.current` branch):
  - The first run, small model, log w1-logs/pairs-small-try.log, answered `alreadyMerged` on 6 same-element
    pairs: move (page) against rename, documentation, attribute or labelMove (peer) on the start and end events.
    The build returned the peer's text byte for byte, so the page's move was lost **silently**.
  - Now: when the build gives back the peer's text after the line merge refused a clash, the answer is
    `sameLines` (`nothingOfPageKept`), so the user gets a notice.
  - A table row pins the told peer win for this shape: "keeps the peer's drawing of an event the page moved and
    the peer renamed, and tells the user (stage one)".
  - The table document cannot reproduce the byte-equal case, because its unused `dc`/`di` declarations make the
    build differ in the frame. The pairs rerun checks it: 0 `alreadyMerged` answers remain.
  - No threshold or measurement definition was changed.
- Spec checks: BpmnElementMerge.cases.spec.ts + elementTextMerge.spec.ts 39 passed; modeler-core typecheck clean;
  `tsc --noEmit -p apps/bpmn-webview/tsconfig.spec.json` clean; `vitest run src/modeler/bpmn src/editorSession`
  in libs/modeler-core: 82 files passed, 1661 tests passed.

## 7. Q1 (pairs on three models, functional, no lock)

    VITE_PEER_SIM=1 VITE_PEER_SIM_ONLY='^pairs$' corepack yarn vitest run --project bpmn-webview-browser \
      --silent=false apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts > w1-logs/pairs-all.log
    -> 4 passed, 364 s (merge+check 69 s small, 191 s gateway, 69 s lanes)
    command python3 w1-pairs.py w1-logs/pairs-all.jsonl ourHost,elementMerge,elementOnly > w1-logs/pairs-all-w1.txt

The controls of all three models: controlsTouch true, controlsLabelsFar [], controlWarnings [].

| Model | Strategy | D tasks kept | D events/gateways/flows kept | S peer wins with a notice | S mixed | S local wins | Different-element misplaced / rows differing from ourHost |
|---|---|---|---|---|---|---|---|
| small | ourHost | 12/16 (75.0 %) | 8/22 (36.4 %) | 14/21 | 7 | 0 | 0 / 0 |
| small | **elementMerge** | **16/16 (100 %)** | **16/22 (72.7 %)** | **14/21 (66.7 %)** | **7** | 0 | **0 / 0** |
| small | elementOnly | 16/16 | 13/22 (59.1 %) | 21/21 | 0 | 0 | 18 / 30 (6 lose an edit ourHost kept) |
| gateway | ourHost | 14/18 (77.8 %) | 7/42 (16.7 %) | 26/35 | 9 | 0 | 0 / 0 |
| gateway | **elementMerge** | **18/18 (100 %)** | **28/42 (66.7 %)** | **26/35 (74.3 %)** | **9** | 0 | **17 / 27** |
| gateway | elementOnly | 18/18 | 25/42 (59.5 %) | 35/35 | 0 | 0 | 35 / 56 (9 lose an edit ourHost kept) |
| lanes | ourHost | 12/16 (75.0 %) | 8/22 (36.4 %) | 14/21 | 7 | 0 | 0 / 0 |
| lanes | **elementMerge** | **16/16 (100 %)** | **16/22 (72.7 %)** | **14/21 (66.7 %)** | **7** | 0 | **2 / 2** |
| lanes | elementOnly | 16/16 | 13/22 (59.1 %) | 21/21 | 0 | 0 | 17 / 145 (6 lose an edit ourHost kept) |

Flow renames against each other (S label/label) are peer wins with a notice for every strategy: 3/3, 5/5 and 3/3.

`elementMerge` D per kind, kept/pairs (small; gateway; lanes):
- Kept everywhere: attribute/rename (event, gateway, task), documentation/rename (event, gateway, task),
  extension/rename (task), extensionItem/rename (task, gateway model only) and move/rename on tasks.
- label/waypoint on flows: 6/6; 8/10 (2 refused); 6/6.
- **labelMove/move events: 0/4; 0/6; 0/4.** labelMove/move on gateways: 0/2.
  - Refused or peer-won: the external label is one drawing with its shape. This is stage one's expected miss.
- **move/rename events: 2/4; 3/6; 2/4.** move/rename on gateways: 1/2.
  - The page's move is lost where the peer renamed: the peer's DI wins whole.
  - The peer's move with the page's rename is kept.
- No `pageWonLayout` answer in any row.

S, `elementMerge`: every refusal is a peer win with the sameLines notice. **The mixed values are the line merge's:**
- documentation/documentation: 4, 6 and 4 pairs. Both documentations are kept, i.e. `documentation=neither`.
- waypoint/waypoint: 3, 3 and 3 pairs. Both bend points end up in one list.
- These pairs never reach the element merge, because the line merge does not refuse them; ourHost has exactly the
  same rows.
- `elementOnly` turns all of them into told peer wins (21/21, 35/35, 21/21). That shows the element merge is
  right on S; the line merge in front of it is what fails S.

Different-element pairs, `elementMerge` against ourHost:
- On small, nothing changes.
- On gateway, 27 rows change. ourHost refused all 27 (peer wins with a notice); Way 1 merges them. 17 of them are
  `placed=false`, i.e. misplaced:
  - Most are flows between two shapes that each side moved, for example move Gateway_Approved / move Task_Fulfil.
    The build re-routes the flow (edgesTouch true), and misplacedElements flags the new waypoints as neither
    side's.
  - 13 of the 27 rows (they overlap with the misplaced ones) also lose or mix a peer DI value: a peer's labelMove
    of a flow label, or a flow's waypoint list.
  - All 27 carry `peerWon=` naming a flow or the gateway.
- On lanes, 2 rows change:
  - append Task_Ship / append StartEvent_Received, and append Task_Ship / append Task_Check.
  - The page's appended task loses its bounds, its flow's waypoints and the lane bounds. The notice names
    `Participant_Orders`, not the task.
- The frozen line is "0 misplaced, no change against ourHost". **Gateway 17 and lanes 2 miss it.**

Silent losses and lost peer values (w1-pairs.py; "new" = not also a silent loss in that row of ourHost):

| Model | elementMerge rows losing a page value without a notice naming the element | of them new vs ourHost | rows losing or mixing a peer value (non-refused) | new vs ourHost |
|---|---|---|---|---|
| small | 26 | 1 | 25 | 0 |
| gateway | 34 | 11 | 36 | 13 |
| lanes | 28 | 3 | 25 | 0 |

- The rows shared with ourHost are the line merge's mixed values, all without any notice:
  - flows adjacent to a moved shape: `di.waypoint[]=neither`, 18 / 14 / 18 rows;
  - doc/doc: 4 / 6 / 4 rows;
  - waypoint/waypoint: 3 / 3 / 3 rows.
- Every new row carries a notice (`peerWon=`), but it names the moved element and not the flows whose waypoints
  followed it. On the lanes appends it names the participant.
- So **no new row is fully silent**. The inherited ones are fully silent.
- In the first small run, before the fix above, 6 more rows were fully silent (`alreadyMerged`).

Q1 against the frozen lines:

| Line | Go | No-go | Way 1 (elementMerge, stage one) | Verdict |
|---|---|---|---|---|
| D tasks | 100 % | < 90 % | 100 / 100 / 100 % | **go** |
| D events, gateways, flows | >= 90 % | < 75 % | 72.7 / 66.7 / 72.7 % | **no-go** (all three below 75 %) |
| S | 100 % peer wins, each told | any local win or mixed value | 66.7 / 74.3 / 66.7 %; 7 / 9 / 7 mixed; 0 local wins | **no-go** (mixed values from the line merge) |
| Different-element pairs | 0 misplaced, no change vs ourHost | any regression | 0 / 17 / 2 misplaced; 0 / 27 / 2 rows changed | **no-go** (gateway, lanes) |

Stage two (the DI pre-pass) was meant to lift D on events and gateways. It was not built: the gate is in section 9.

## 8. Q3 (same run)

Clean rows of `elementMerge`, all rows, and in brackets the rows ourHost refused (Way 1's own results):

| Model | clean rows | wf=false | not drawn | import warnings | edgesTouch=false | labelsNear=false | churn != 0 | gate != admitted |
|---|---|---|---|---|---|---|---|---|
| small | 810 (21) | 0 (0) | 0 (0) | 0 (0) | 5 (0) | 0 (0) | 1 (1) | 0 (0) |
| gateway | 2133 (86) | 0 (0) | 0 (0) | 0 (0) | 7 (0) | 2 (0) | 6 (6) | 0 (0) |
| lanes | 810 (23) | 0 (0) | 0 (0) | 0 (0) | 5 (0) | 0 (0) | 9 (9) | 0 (0) |

- The edgesTouch=false and labelsNear=false rows are the line merge's own; ourHost has the same counts, 5/7/5 and
  0/2/0.
- Churn (lines neither side holds, outside the elements both changed) is non-zero on Way 1's own rows:
  - small: 1 row, append StartEvent / move StartEvent, 3 lines.
  - gateway: 6 rows, 1 line each: move Gateway_Approved against rename, documentation, attribute, labelMove or
    move Task_Review; plus append StartEvent / move StartEvent with 3 lines.
  - lanes: 9 rows:
    - 1 line each: attribute / rename on Task_Check, Task_Ship, StartEvent_Received and EndEvent_Shipped;
      attribute EndEvent_Shipped / move and / labelMove.
    - append StartEvent / move StartEvent: 1 line.
    - The two append/append rows: 3 lines.
  - Which lines they are: **not traced**. The pairs log keeps no texts.
- Verdict against "Go: 100 % well-formed, 0 new warnings, 100 % edges touch, 100 % labels near, churn 0; No-go:
  any new warning or broken edge":
  - Nothing new is broken: no new warning, no broken edge, and every merged text passes the gate.
  - Churn is not 0 (1 / 6 / 9 rows).
  - **Between** (misses go, not no-go).
  - This churn is in the browser's real serialisation. The Node bench's 0-churn result (section 3) holds only for
    the generator models.

## 9. Day-2 gate (plan section 7)

"Q2 bench below the no-go line? Else stop Way 1 stage two and the online run."

- **Decision: the gate fails. Stage two (DI pre-pass, #3009 fix) and the online timed run were not built.**
- The Q2 bench (section 3, 9af8830d3, under the lock) gives p95 2420-3690 ms at 2000 nodes for every pair kind,
  above the 2000 ms no-go line.
- At 500 nodes the go line (300 ms) is missed by every kind: p95 535-3532 ms, medians 498-695 ms.
- Nothing measured since changes that. The prototype fix above adds no parse; it only answers sameLines in place
  of alreadyMerged.
- Q1 for events, gateways and flows therefore stays at stage one's numbers (section 7).

## 10. Q5: undo as a revert merge (Way 1b)

### Functional, on the pairs (same run as section 7)

Rows: every `elementMerge` same-element row whose crossing kept the page's edit:
- small: 106 rows (32 D, 74 other same-element kinds);
- gateway: 154 rows (46 D, 108 other);
- lanes: 106 rows (32 D, 74 other);
- S: 0 rows, since every S crossing lost the page's edit.

| Model | Set | line (mergeCrossingEdit) | way1 (line, then element) | element alone |
|---|---|---|---|---|
| small | D (32) | 20 applied, 12 refused | **32 applied** | 29 applied, 3 refused |
| small | other (74) | 66 applied, 8 refused | **74 applied** | 69 applied, 2 refused, **3 peer reverted** |
| gateway | D (46) | 21 applied, 25 refused | **46 applied** | 43 applied, 3 refused |
| gateway | other (108) | 83 applied, 25 refused | **108 applied** | 103 applied, 1 refused, **4 peer reverted** |
| lanes | D (32) | 20 applied, 12 refused | **32 applied** | 29 applied, 3 refused |
| lanes | other (74) | 62 applied, 8 refused, 4 not well-formed (gate: invalidMerge) | **70 applied, 4 not well-formed (gate: invalidMerge)** | 70 applied, 2 refused, **2 peer reverted** |

- The element merge alone reverts a peer on 9 move/append rows. Example: the page moved Task_CheckOrder, the peer
  appended a task to it; undoing the move with the element merge moves the peer's appended task and flow too.
- `way1` runs the line merge first, which applies these undos cleanly, so it reverts no peer.
- On the 4 lanes rows (extension / attribute on Task_Check and Task_Ship, both orders), the line merge writes a
  text that is not well-formed. The gate refuses it (`invalidMerge`), so in the product that undo is refused with
  a notice. This is a line-merge defect that predates the spike; not traced.

### Timing (Node, under the soak lock)

Lock taken 09:17:05, released 09:19:20. Load averages 4.27 7.39 6.03 at the start and 3.58 6.04 5.69 at the end:
other agents were running.

    ELEMENT_MERGE_COST=1 corepack yarn vitest run --project modeler-core --silent=false \
      libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/BpmnElementMerge.cost.spec.ts -t "undo as a revert merge"
    -> 4 passed; raw lines w1-logs/q5-undo-bench.jsonl (16 ELEMENT_MERGE_UNDO lines), full log w1-logs/q5-undo-bench.log

15 runs after 2 warm-ups; p95 is nearest rank, i.e. the slowest run; times are merge plus gate.

| Nodes | Serialisation | Kind | line: outcome, median / p95 ms | way1: outcome, verdict, median / p95 ms | way1 longest sync max |
|---|---|---|---|---|---|
| 500 | ours | rename/attribute | sameLines (refused), 3.3 / 4.6 | merged, admitted, applied, **681.7 / 704.0** | 704.0 |
| 500 | ours | rename/documentation | sameLines (refused), 2.7 / 3.2 | merged, admitted, applied, **680.1 / 701.3** | 701.3 |
| 2000 | ours | rename/attribute | sameLines (refused), 11.8 / 13.3 | merged, admitted, applied, **2765.3 / 2936.8** | 2936.8 |
| 2000 | ours | rename/documentation | sameLines (refused), 12.0 / 14.0 | merged, admitted, applied, **2807.2 / 2955.8** | 2955.8 |
| 500 | generator | both kinds | lineBound (refused), 6.2-6.3 / 7.0-7.2 | lineBound (refused), 6.1-6.2 / 6.8-7.0 | 7.0 |
| 2000 | generator | both kinds | lineBound (refused), 12.8-12.9 / 14.4-18.0 | lineBound (refused), 13.0-13.1 / 18.5-18.7 | 18.7 |

- On the generator's serialisation, every undo is refused (`lineBound`): Way 1's crossing merge rewrote the whole
  file in our format, so the undo's base (the generator's text) and its theirs differ on every line. Way 1 only
  calls the element merge on `sameLines`, so the undo never reaches it.
- In the product, the page's own text is our serialisation, so the "ours" rows are the realistic ones.

Q5 against the frozen lines:
- Go needs both:
  - 0 reverted peers;
  - Way 1b at least 80 % of D undos applied with p95 at most 300 ms at 500 nodes.
- No-go: any reverted peer.
- Way 1 (`way1`):
  - 0 reverted peers;
  - D undos applied 32/32, 46/46 and 32/32 (100 %);
  - p95 at 500 nodes 701-704 ms, more than 2x the 300 ms line.
  - Verdict: **between**. No reverted peer, but the time misses go.
- The element merge alone would be a no-go: 9 reverted peers.

## 11. Q4 (rechecked at a317de43c)

    git diff --stat 2c2e685f0 -- libs/bpmn-merge libs/bpmn-diff
     libs/bpmn-merge/src/index.ts | 4 +++-   (3 export lines; 0 in decide/, project/, libs/bpmn-diff)
    corepack yarn workspace @miragon/bpmn-modeler-merge test -> Test Files 95 passed (95), Tests 2803 passed (w1-logs/q4-merge-test.log)
    corepack yarn workspace @miragon/bpmn-modeler-diff test  -> Test Files 18 passed (18), Tests 411 passed (w1-logs/q4-diff-test.log)

No spec file in libs/bpmn-merge changed. **Go.**

## 12. Way 1's verdict (plan section 5 "A way's verdict")

| Question | Frozen line | Way 1 | Verdict |
|---|---|---|---|
| Q1 D tasks | go 100 %, no-go < 90 % | 100 % on all three models | go |
| Q1 D events/gateways/flows | go >= 90 %, no-go < 75 % | 72.7 / 66.7 / 72.7 % | **no-go** |
| Q1 S | 100 % told peer wins; no-go any mixed or local win | 7 / 9 / 7 mixed (line merge), 0 local | **no-go** |
| Q1 different-element pairs | no-go any regression | 17 (gateway) and 2 (lanes) misplaced where ourHost refused | **no-go** |
| Q2 500 nodes | go <= 300 ms; no-go > 600 ms after B4 | p95 535-3532 ms; B4 not built (estimate 600-650 ms) | between / not measured after B4 |
| Q2 2000 nodes | go <= 1000; no-go > 2000 ms | p95 2420-3690 ms | **no-go** |
| Q3 | go: 0 new warnings, edges, labels, churn 0; no-go: new warning or broken edge | 0 new warnings or broken edges; churn on 1 / 6 / 9 rows | between |
| Q4 | 0 lines in decide/project, <= 10 export lines | 3 export lines, suites green | go |
| Q5 | 0 reverted peers; >= 80 % D applied, p95 <= 300 ms | 0 reverted, 100 % applied, p95 701-704 ms | between |

The hard gates of section 5:
- 0 silent loss: **fails**. Way 1 keeps the line merge's mixed values without a notice:
  - documentation and waypoint lists: 7 / 9 / 7 S pairs;
  - adjacent waypoints: 18 / 14 / 18 rows.
  - The element merge adds no fully silent row after the fix.
- 0 reverted peers: holds in Q5. In the crossings, the gateway model has 13 new rows that lose or mix a peer DI
  value, each with a `peerWon` notice.
- 0 new import warnings: holds.
- Decided direction (no `decide` change): holds.

**Way 1 verdict: no-go.**
- Q1 is below its no-go line on events, gateways and flows, and on S.
- Q2 is above its no-go line at 2000 nodes.
- The silent-loss hard gate fails through the line merge it runs first.
- What the numbers support, for the follow-ups:
  1. The element merge's per-property rule works on tasks (100 % D, attribute/rename included).
  2. On S, the element merge alone gives 100 % told peer wins on all three models. A Way 1 that sends every
     same-element crossing to the element merge, not only the line merge's refusals, would fix S. That variant is
     not measured as Way 1: `elementOnly` also changes different-element pairs (17-35 misplaced) and is slower.
  3. Events and gateways need the DI pre-pass (stage two), not built.
  4. Time: about 2.1-3.7 s at 2000 nodes, and the merge never yields. Only part of that is the duplicate parses
     (#2730 B4, 5 of 19 document parses), so B4 alone cannot reach the 2000-node no-go line. No fix with a size
     brings Q2 to go, so even with Q1 fixed this would not be a "conditional go".

## 13. Not done / not checked

- Stage two (DI pre-pass, the #3009 fix) and the online Way 1 timed run: not built, because the day-2 gate
  failed (section 9).
- Rerun of Q1 for events, gateways and flows after stage two: not run, as stage two was not built.
- A hybrid Way 1 that sends any same-element crossing to the element merge: not built or measured (see 12.2).
- Which lines make up the churn rows of section 8: not traced.
- The line merge's not-well-formed undo texts on lanes (section 10): not traced.
- The modeler-core coverage gate still fails on the spike adapter, as in the first half: not fixed and not rerun.
- The full `bpmn-webview` coverage gate, repo lint, knip and fitness: not run.
- The 500-node Q2 outlier (rename/attribute p95 3532 ms): not rerun.

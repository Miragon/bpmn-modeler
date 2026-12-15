# Spike #3037: how to measure it (harness notes)

Read on origin/main b89919a8f (2026-12-14). Paths are relative to the repository root; line numbers are
those of origin/main. Nothing was run; every count below is read in code or quoted from #2008, unless it
says "computed".

## 1. What the harness has today

### The pairs (timing-free)

- Gated by `VITE_PEER_SIM=1` and `VITE_PEER_SIM_ONLY` matching `pairs`
  (apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts:1096).
- Boots one webview on the small model (`C7_ORDER_PROCESS_XML`, our serialization), :1110-1112.
- Six kinds: `move | rename | append | label | waypoint | extension` (:1045); targets per kind :1132-1142
  (move/rename on flow nodes, append on flow nodes with an outgoing flow, label/waypoint on sequence flows,
  extension on activities). Each edit starts from a fresh `importXML(opened)` (:1210-1221), made with the
  modeling API (`makeEdit`, :1167-1206), exported with `saveXML`.
- Every L edit is paired with every P edit (:1240-1241); relation `same` when both edits name the same
  element id, `adjacent` by graph neighbours, else `apart` (:1242-1247).
- For each strategy in `mergeStrategies` (:137-152): merge, `patchText`, then `wf=` (well-formed),
  `imports=` (`importsInEditor`, boots a fresh webview per distinct merged text, :382-409),
  `both=` (every line either side added is present, :1248-1251, :1295), `placed=` (`misplacedElements`,
  :1280-1284), `edgesTouch=` (:1298). Logs `PEER_PAIRS_RESULT` (:1311-1321).
- Small model: 4 flow nodes, 3 flows, 2 activities (fixture apps/bpmn-webview/src/__fixtures__/c7-order-process.ts:9-25),
  so 4+4+3+3+3+2 = 19 edits per side and 361 pairs per strategy; same-element pairs (computed):
  start event 3x3, each task 4x4, end event 2x2, each flow 2x2 = 9+16+16+4+12 = 57. This matches the 361 / 57
  in #2008's Results of 2026-12-14 ("refuses 19 of 57 same-element pairs").
- A second, ungated spec already asks the same-element question for the line merge only:
  apps/bpmn-webview/src/composition/sameElementPairs.browser.spec.ts:49-127 — move/rename on every flow node of
  three models (small, `GATEWAY_PAIRS_XML`, `LANES_PAIRS_XML` from apps/bpmn-webview/src/__fixtures__/pairModels.ts:10,42),
  and pins that only a task's move/rename merges (:120-123). It checks the import on the same live webview
  (`bpmnjs.importXML(merged)`, :103-108) instead of booting one per text.

### The timed runs

- Configs `<model>-n<people>-P<s>s-<serializer>` (:79-115); models small, medium500, medium500raw, large2000
  (:76, generator scripts/perf/largeBpmnModel.mjs:5-6: 500 = 10 rows x 50, 2000 = 40 x 50).
- Local edits are renames only: `modeling.updateLabel(element, name + " [Ln]")` (:571-573), every 3 s on
  average (:69). Peer writes are text renames on the host's text (`renameElement`, :579-583), optionally
  re-serialized foreign (:586-588), at `peerMeanMs` per peer, `people - 1` peers (:470-483).
- The host merges by default (`crossingEdits: "merge"`, :441; :64). The emulated host's merge is hard-wired:
  `HostDocument.merge` calls `mergeCrossingEdit` then the gate `admitMergedBpmn`
  (apps/bpmn-webview/src/testing/hostDocument.ts:152-163). Only the gate is injectable (`admitMerged`, :40-43, :66).
  The merge is synchronous and "a write applies at once" (:46-52).
- Each merged write keeps its sides (`HostTextVersion.sides`, hostDocument.ts:29-35, :160); the run checks them
  with `misplacedElements` (spec :627-638) and counts `misplaced` = kept local markers not in their element's
  name (:621-625).
- Offline strategies run only with `VITE_PEER_SIM_MERGE=0` (the host drops): crossings recorded at
  `import.parse.start` (:513-547, base/ours kept only when `!HOST_MERGES`, :529-542) and dropped writes
  (:811-844), merged by `tryMerges` (:337-362) and import-checked (:865-884); summary `merges` (:886-907).
- Timings recorded: `importMs` = `import.parse.start` to `import.done` wall time (:513-554, :760-762),
  `receiptToImportDoneMs`, `acceptLatency`, `restoreMs`. No host merge time, no long-task (page block)
  observer in the timed runs. The block is measured elsewhere: packages/bpmn-modeler/src/importBlock.browser.spec.ts
  (`VITE_IMPORT_BLOCK=1`, PerformanceObserver `longtask`, :64-87; 500/2000/5000 presets, :111-133).

### misplacedElements (apps/bpmn-webview/src/testing/mergedModel.ts:89-114)

- Per id (model and DI alike), compares the element's "own content" (tag, attributes, children with an id
  cut to `#id`, :61-73, :259-298).
- `isPlaced` (:116-133): where both sides changed the element, the merged one may equal **either side
  whole** (:126) or combine both (`combinesBoth`, :139-178, per attribute via `threeWayAllows`, :180-184).
- So it answers "did each edit land in its own element, and nothing else change", not "were both edits kept":
  a peer-wins result on the same element passes. That is right for Stage A (peer wins) and wrong as the
  spike's acceptance check.
- The line check `both=` (spec :1295) is wrong the other way for an element-level merge: a task line holding
  the local name and the peer's attribute is a line neither side wrote, so `both=false` although both are kept.

## 2. Plugging in a Way 1 strategy (pure text function)

### Pairs

- Add an entry to `mergeStrategies` (spec :137-152) with the existing type
  `MergeStrategy = (base, current, next) => Hunk[] | undefined` (:163), returning the merged text as one hunk
  `[{ at: 0, deleteCount: current.length, insert: merged }]`, exactly as `ourHost` does (:145-151); `undefined`
  for a refusal, `[]` for already merged. Totals, `misplacedKinds`, rows and the import check then come for free
  (:1252-1308).
- `libs/bpmn-merge` is async: `computeMerge` (libs/bpmn-merge/src/classify/service/computeMerge.ts:23) and
  `buildMerged` (libs/bpmn-merge/src/build/service/buildMerged.ts:46-49) return promises. The strategy type must
  widen to `Hunk[] | undefined | Promise<…>` and be awaited at spec :348 (`tryMerges`, then async) and :1260.
- Suggested shape: one type for both harness users, `(sides: CrossingEditSides) => CrossingEditMerge |
  Promise<CrossingEditMerge>` (types in libs/shared/src/textMerge/domain/crossingEdit.ts:6-13, :29-34), with an
  adapter to hunks for the pairs. The same function then plugs into the emulated host and, later, the core.
- Record `churnLines(theirs, merged, markers)` (spec :284-300) per Way 1 result: a merge that re-serializes the
  whole text (bpmn-merge builds through moddle, not checked) changes lines outside the edits, which designIQ's
  `Y.Text` sends to every peer and which can make the incremental import (#2989) fall back.

### Timed runs

- Offline (no harness change beyond the strategy): `VITE_PEER_SIM_MERGE=0` merges every crossing by every
  strategy after the run (spec :771-844) and counts `rescued` (:901-903). Cheap, but blind to feedback: the
  merged text is never imported, never re-crossed, and its time costs nothing.
- Online (the real question): the emulated host must run Way 1 instead of `mergeCrossingEdit`:
  1. add `mergeCrossing?: (sides) => CrossingEditMerge | Promise<CrossingEditMerge>` to `HostDocumentOptions`
     (hostDocument.ts:40-43, used at :154), pass it through `EmulatedExtensionHostOptions`
     (apps/bpmn-webview/src/testing/emulatedExtensionHost.ts:59-69, :121) — `BootWebviewOptions` extends that
     (apps/bpmn-webview/src/testing/webviewUnderTest.ts:43) — and pick it with an env such as
     `VITE_PEER_SIM_HOST_MERGE=<strategy>`;
  2. make the host write path async and copy the core's retry: the core re-reads the document after its awaited
     gate and merges again up to 3 times, else refuses `keptChanging`
     (libs/modeler-core/src/editorSession/service/CrossingEditMerge.ts:18, :70-83). Today the emulator cannot
     play a peer write landing during the merge (hostDocument.ts:49-52). With a merge of 0.7–0.8 s at 500 nodes
     and 2.7–3.1 s at 2000 (#2008, "What is known already" in #3037), that window is the main effect:
     at n4-P3s the 3 peers write about once per second (spec :470-483), so (computed, Poisson, merge time
     only) one attempt survives with p = e^-0.75 ≈ 0.47 at 500 and e^-2.9 ≈ 0.055 at 2000, and all three
     attempts fail with ≈ 0.15 and ≈ 0.84. A synchronous emulator would hide that.
  3. run the merge off the page's thread (a module Worker in the browser project; not checked that the repo's
     Vitest browser config serves one), or its time shows up as page blocking that the real extension host,
     a separate process, would not cause on the page (it would stall the extension host instead).
- The run's existing checks then apply: `mergedWrites` via `misplacedElements` on each version's sides
  (spec :627-638), loss, `lostByElement` (:966-971), notices. Add a count of `keptChanging` and of the host
  merge time per merged write (`performance.now()` around the call in `HostDocument.merge`).

## 3. Measuring a Way 2 strategy (needs the page) in the pairs

### The replay, inside the booted webview

- The pairs already hold one live webview and re-import per edit (spec :1210-1221). A page strategy is: on that
  webview, `importXML(peer.text)` (the peer's text imported, as after an outside change), replay the local edit
  by element id, `saveXML` — the export is the merged text. It must run before `webview.dispose()` (:1230), since
  only one webview may be live (webviewUnderTest.ts:83-85) and `importsInEditor` boots its own (spec :382-409).
  So: compute all page results in the edit-building phase, keep them per (L, P) pair, and feed them into the
  pair loop as if a strategy had returned one whole-text hunk.
- Three replay sources, from optimistic to production-like:
  1. `pageRecipe` (upper bound): call `makeEdit(local.kind, registry.get(local.elementId), "L")` again (:1167-1206).
     It replays the intent, not the recorded change.
  2. `pageCommands` (what a Way 2 build would do): while the local edit is made, record the executed commands and
     contexts (eventBus `commandStack.execute`/`commandStack.changed`, or `commandStack._stack`; not checked in
     code which one carries enough), store contexts with element objects replaced by ids, and after the peer
     import re-execute them with ids rebound. From bpmn-js (not checked in this repo): a move is relative
     (`elements.move` holds a `delta`), a label is absolute (`element.updateLabel` holds `newLabel`), waypoints
     are absolute, an append creates a new shape whose id must be kept, `element.updateProperties` holds moddle
     objects created against the old tree. This is the issue's open risk ("whether an edit can be applied again
     by element id"), so the measurement must count per kind: replay threw / element missing / applied.
  3. `pageDiff` (optional): derive the change from `elementSnapshots(base)` vs `elementSnapshots(ours)` of
     `libs/bpmn-diff` (exported at libs/bpmn-diff/src/index.ts, `elementSnapshots`; `computeDiff` gives ids only,
     libs/bpmn-diff/src/present/domain/diffResult.ts:32-46) and apply it with modeling calls.
- Do not replay the edit as "append the marker to the current name" (what a test hook would naturally write):
  that keeps both renames by construction. Replay the recorded absolute name; then local wins a rename clash,
  the opposite of Stage A's "peer wins" — report which side won.
- The page import in the pairs is a full `importXML`; production Way 2 sits on the incremental import (#2989,
  not merged; its prototype is on the unpushed branch `spike-2983/incremental-chain`, per #2989). That changes the
  cost, not the outcome, as long as #2989's safety net holds (export equals our serialization of the incoming
  text).
- A Way 2 result is checked like any other: well-formed, import, `misplacedElements` against
  (base = opened, local = L text, peer = P text), the per-property check (section 5), `edgesTouch`.

### Way 2 in the timed runs (later)

- Host in `crossingEdits: "drop"` (hostDocument.ts:37-38, :122-124), and the page replays its own dropped edits
  after the import. The spec already finds the wiped edits at `import.parse.start` (spec :521-527) and can
  snapshot `ours` there (:529-532). A test hook at `import.done` that re-executes the recorded command is a
  stand-in for the page code; the honest version is page code in the kernel (not a harness question).
- Sides for the checks: base = the text the page represented (`lastHeldText(host, representedRevision)`, :541),
  local = `ours` at parse start, peer = incoming, result = the page's next sync. Extra metrics: re-crossings per
  replayed edit (the replay's sync can cross again), accept latency (:661-674), and the notices that are now wrong
  (a drop the page later re-applies must not leave a "lost" notice).

## 4. Same-element pair kinds: today and to add

### Today (small model, computed from :1132-1142)

| Element | L x P kinds |
|---|---|
| start event | move, rename, append (9 pairs) |
| each task | move, rename, append, extension (16 pairs each) |
| end event | move, rename (4) |
| each flow | label, waypoint (4 each) |

So present: rename/move both orders, rename/rename, move/move, extension vs rename/move/append/extension,
append vs move/rename/append, flow label vs waypoint, label/label, waypoint/waypoint. The small model has no
`extensionElements` and no `documentation` (fixture :7-25), so `extension` is always both sides' first
`extensionElements` (the doubled-container case, mergedModel.ts:215-226).

### To add for the spike's first question

| Spike pair | Kind to add | Edit (modeling API) | Applies to |
|---|---|---|---|
| rename vs documentation | `documentation` | `updateProperties(el, { documentation: [moddle.create("bpmn:Documentation", { text: "[T]" })] })` | flow nodes |
| rename vs property | `attribute` | `updateProperties(el, { <one camunda attribute>: "[T]" })`, e.g. `camunda:jobPriority` (not checked that camunda moddle defines it on every flow node) | activities at least |
| rename vs move | exists | | |
| label vs move | `labelMove` | `moveShape(el.label, delta)` (the external label alone) | events, gateways, named flows |
| extension vs rename | exists; add `extensionItem` | add one `camunda:property` to an existing `camunda:properties` | needs a fixture whose task already has one |
| rename vs rename, move vs move | exist | | |
| documentation/documentation, attribute/attribute, labelMove/labelMove | same-property controls | | |

- Run the pairs on all three models, not only the small one: `GATEWAY_PAIRS_XML` (an external label on a gateway
  and events, where every rename rewrites the label bounds) and `LANES_PAIRS_XML` (a move re-appends
  `flowNodeRef`). Both exist (pairModels.ts:10, :42) and are used by sameElementPairs.browser.spec.ts:50-54.
- The attribute kind is the sharpest test of "per property": it sits on the same start-tag line as `name`, so
  the line merge must refuse it and only an element-level merge or a replay keeps both.
- A removal kind (peer deletes, local edits) is worth one row for Way 2: the replay target is gone.

## 5. What "both kept" means per property, and how to check it

Keep `misplacedElements` as it is (it is Stage A's and #3124's criterion). Add a per-property check in
apps/bpmn-webview/src/testing/mergedModel.ts that reuses `ownContents`, `kindsHeldOnce`, `onlyChildOf` and
`threeWayAllows` (:180-246): for each id and each property — an attribute, a child without an id held at most once
(`documentation`, `dc:Bounds`, `bpmndi:BPMNLabel`), a repeated child list (waypoints as one ordered list,
`camunda:property` items keyed by name) — classify the change (only local / only peer / both alike / both
differ) and report:

- `lost`: a property only one side changed whose merged value is not that side's. Empty = both kept.
- `clash`: a property both changed differently, with the winner (`local`, `peer`, `neither`). A same-property
  pair is acceptable when the winner is one whole side's value and the rule is consistent.

Per property:

| Property | Both kept when | Derived parts to check |
|---|---|---|
| name (rename) | the element's `name` is the renaming side's | external label bounds of events/gateways/flows: a geometric check `labelsNearTheirShapes` (like `edgesTouchTheirShapes`, mergedModel.ts:14-57), not equality with a side |
| documentation | the `bpmn:documentation` text is the documenting side's | none |
| attribute | the attribute value is the setting side's | none |
| move | the shape's `dc:Bounds` are the moving side's (Way 1), or base + both deltas (Way 2 move vs move; report it apart) | connected edges' end points touch the shapes (`edgesTouchTheirShapes`), label near its shape |
| flow label vs waypoint | the flow's name from one side, its waypoints from the other | label near the edge |
| extension | each side's `camunda:property` present once, one `extensionElements` | doubled container (already in `misplacedElements`) |

Note that the DI is a separate id (`Task_X_di`): report per model element by joining DI ids through
`bpmnElement`, as the pairs' `relation` uses model ids (spec :1243).

In the timed runs, markers only work for text properties (name, documentation, an attribute); a move carries no
marker, so either keep moves to the pairs or give each local and peer move a distinct delta and check the final
bounds against the ledger of kept deltas.

## 6. Cost at 500 and 2000 nodes

### Host time (Way 1)

- Measure in Node, as the earlier bpmn-merge numbers were (#2008 comment 7517833768): a gated bench of the pure
  function over prepared sides at 500 and 2000 nodes (presets scripts/perf/largeBpmnModel.mjs:5-6), per pair kind:
  median and p95 of the merge, the longest synchronous stretch (the event-loop block the extension host feels),
  moddle parses per merge (19 at 2000 today, #2730), plus the gate's parse that follows
  (`BpmnCrossingEditRules.admitMerged`, libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/BpmnCrossingEditRules.ts:20-33).
- The sides can come from text helpers (`renameElement`, `moveShape` in apps/bpmn-webview/src/testing/peerEdits.ts:25-50),
  but that module imports bpmn-js at the top (:1-2), so a Node bench needs the pure helpers split out or copied.
  A move by text leaves the connections' waypoints alone (:38-41), unlike a bpmn-js move.
- The bound that matters is the keptChanging rate in section 2, not the time alone: today's "usable" limit for a
  peer's change to show is 1 s at p95 (criterion 8 in comment 7517833768).

### Page blocking

- Way 1: the page imports the peer's text, then the merged text — two full imports per crossing (today p50 97 ms
  at 500 and 322 ms at 2000, worst seed, #2008 Results 2026-12-14).
- Way 2: import of the peer's text (full today; #2989's patch 157–160 ms vs 437–442 ms full at 2000, per #3037)
  plus the replay plus the export of the new sync, all on the page. Measure in a gated browser spec beside
  packages/bpmn-modeler/src/importBlock.browser.spec.ts: same `openLarge` (:50-61) and `measure` with a
  `longtask` observer (:64-87), steps "reload peer text, replay, export", 2 warm-ups and 15 runs (:20-21).
  Limits: 150 ms at 500 and 500 ms at 2000 (criterion 8; the 500-node one is the importBlock budget, :10-11).
- In the timed runs, add a `longtask` observer around each crossing (from the receipt to the next accepted sync)
  and report the longest task per crossing; `importMs` alone is wall time, not blocking.

## 7. Size and order

- Harness work, roughly (estimated, not counted): strategy type widened and awaited ~30 lines; page strategies in
  the pairs ~80; new pair kinds and the two extra models ~80; per-property check with its spec ~250; injectable,
  async host merge with the core's retry ~150; cost bench ~150; timed-run kinds and long-task observer ~150.
  About 900 lines of test code, so it should be scoped with the user before building (memory: size before building).
- Order that answers the questions soonest: (1) per-property check + new kinds + three models in the pairs, with
  `ourHost`, a bpmn-merge strategy and `pageRecipe`/`pageCommands` — answers Q1 and Q3 (imports without warning);
  (2) Node bench of the Way 1 merge and the browser block of Way 2 at 500/2000 — answers Q2; (3) online Way 1 in the
  timed runs with the async host, only if (1) and (2) leave Way 1 in.

## Not checked

- Whether `commandStack` events carry enough context to replay each kind by id.
- Whether the repository's Vitest browser project serves a module Worker.
- Whether bpmn-merge re-serializes the whole text, and its churn on a peer's text.
- `crossingBpmnEdit.cases.json` (libs/modeler-core/src/modeler/bpmn/domain/) as an acceptance suite for Way 1.
- The export (`saveXML`) time at 2000 nodes.
- Nothing was run; no pair outcome by kind was measured here.

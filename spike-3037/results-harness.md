# Spike #3037: harness results (agent H)

Branch `spike-3037/harness`, pushed, head `f88426493` (from origin/main 2c2e685f0). Worktree
<checkout of spike-3037/harness>. Six signed commits, all test code in
`apps/bpmn-webview/src/{testing,composition,__fixtures__}`; no production file touched. Paths below are
relative to the worktree and cite the branch head.

## What was built (plan section 5 "Harness changes", section 7 H days 1-2)

| Plan row | Done | Where |
|---|---|---|
| `propertyOutcomes(base, local, peer, merged) => { lost, clash }` with a spec | yes | apps/bpmn-webview/src/testing/propertyOutcomes.ts:67; spec propertyOutcomes.spec.ts (21 cases) |
| `labelsNearTheirShapes(xml)` beside `edgesTouchTheirShapes` | yes | apps/bpmn-webview/src/testing/mergedModel.ts:73 (threshold :67, 20 px); `labelsFarFromTheirShapes` :78 names the DI ids |
| Pair kinds `documentation`, `attribute`, `labelMove`, `extensionItem` | yes | peerChangeCrossingSim.browser.spec.ts:1178 (kinds), targets in the pairs `it.for`, `makeEdit` (labelMove :1450-1453) |
| Pairs on three models | yes | spec :85 (`VITE_PEER_SIM_PAIR_MODELS`, default `small,gateway,lanes`), :185; fixture apps/bpmn-webview/src/__fixtures__/pairModels.ts:86 |
| `MergeStrategy` may return a promise, awaited at both call sites | yes | spec :198 (type), :205 (`crossingStrategy` adapter), :400 (timed runs' `tryMerges`), :1662 (pairs) |
| Page-result slot | yes | spec :1259-1292 (`PairPage`, `PagePair`, `PageResult`, `PageStrategy`, `PAGE_STRATEGIES` with `pageRecipe`), :1525 |
| Row fields `lost=`, `clash=`, `labelsNear=`, `churn=` | yes, as JSON fields of each row (plus `drawn`, `warnings`, `gate`, `page`, `element`) | spec, rows push before :1769 |
| Emulated host: "applied through" sequence per push | yes | apps/bpmn-webview/src/testing/emulatedExtensionHost.ts:61 (`APPLIED_THROUGH_SYNC_FIELD`), :107 (`pushes`), :282-310; spec emulatedExtensionHost.spec.ts (2 cases) |
| Long-task observer per crossing in the timed runs | yes | spec :563 (observer), :1089 (`longestTaskPerCrossingMs`) |

Not built (not in H's rows): the injectable async host merge with the core's 3-attempt retry and a Worker
(the online Way 1 run, W1's day-4 row, plan section 2 "Online run ~150"). `HostDocument.merge` is still
`mergeCrossingEdit` only (apps/bpmn-webview/src/testing/hostDocument.ts, unchanged).

## Definitions I fixed while building (before any W1 or W2 number existed)

All of these were set or changed on the harness's own controls and on `ourHost`/`pageRecipe` rows. No
threshold of plan section 5 was touched. W1 and W2 had produced no numbers through this harness.

1. **Property granularity** (propertyOutcomes.ts:50-65 doc). A property is an attribute, the text, a child
   with an id (membership), a child without an id that no side holds twice (whole if it holds no element,
   e.g. `documentation`, `dc:Bounds`; else each of its own properties, e.g. `extensionElements.camunda:properties...`),
   or a repeated child: by `name` (`camunda:property[owner]`), by text (`incoming{Flow_1}`), else one ordered
   list (`di.waypoint[]`). DI counts under the model id it shows (`di.`), the plane under its process.
2. **A merge that doubles a held-once child** (e.g. two `bpmn:documentation`) holds neither side's value:
   first run showed `ourHost` keeping both documentations of a doc/doc pair, which the first version scored as
   "both kept". Now it is `clash ...=neither` (a mixed value).
3. **External label bounds are derived.** First run scored the label bounds a rename or a move rewrote as a
   lost property (label/waypoint on flows, rename/move on events), which no correct merge can keep. Rule now
   (propertyOutcomes.ts:94-112): a side's label change counts only where that side changed nothing else of
   the element (a label moved on its own, `labelMove`); it is judged as `di.label`, the label centre's offset
   from its shape centre (an edge: from its waypoints' box centre), within 2 px (:47). Every other label
   change is left to `labelsNear`. So labelMove vs move is kept only if the label keeps the mover-side offset
   from the moved shape ("base plus both deltas"), and labelMove vs rename only if the offset is the mover's.
4. **`bothKept` = `lost` and `clash` both empty.** A D pair with any clash does not count as kept.
5. **`churn`** (propertyOutcomes.ts:152) = lines of the merged text that neither side's text holds, outside
   the elements both sides changed (line owner = innermost element with an id; DI mapped to its model id).
   The plan's pointer was `churnLines` (spec :284-300); that counts the local edit's own non-marker lines
   (a move's bounds) as churn, so it does not measure "lines changed outside the merged elements" (plan Q3).
   `ourHost` scores 0 on every clean row of all three models, as a line merge must.
6. **`drawn`** (spec :469) = no page error and every `BPMNShape`/`BPMNEdge` of the merged text drawn.
   `imports=` keeps its old meaning (both markers in names and the element count); it fails every S pair
   whose winner holds one side's marker by design, so it is not a Q3 criterion for S.
7. **`warnings`** = bpmn-js import warnings the page logged for the merged text (spec :442). All controls
   (every single-side edit text of the three models) import without a warning.
8. **`labelMove` delta**: first 25 px sideways; the control `labelMove Flow_5` (a vertical flow's label) then
   lay 33 px from its edge and failed `labelsNear`. Changed to 10 px sideways (spec :1453). Controls of all
   three models now pass `edgesTouch` and `labelsNear`.
9. **Gateway model**: the plan's `GATEWAY_PAIRS_XML` has no `camunda:properties` list and no named flow, so
   `extensionItem` and a flow `labelMove` had no target. The pairs use `GATEWAY_DETAILED_PAIRS_XML`
   (pairModels.ts:86): the same model plus one `camunda:property` on `Task_Review` and the gateway's flows
   named `yes`/`no` with labels. `sameElementPairs.browser.spec.ts` keeps the plain model.
10. **`attribute` targets all flow nodes**, not only activities: `camunda:jobPriority` is defined on
    `camunda:JobPriorized`, which extends `camunda:AsyncCapable` = `bpmn:Activity`, `bpmn:Gateway`,
    `bpmn:Event` (node_modules/camunda-bpmn-moddle/resources/camunda.json; answers the plan's "not checked").
11. **Pairs' host mode**: the pairs' webview boots its host with `crossingEdits: "drop"`
    (`VITE_PEER_SIM_PAIRS_HOST_MERGE=1` for `merge`, spec :83). It only matters for a page strategy's
    `receiveFromHost`; every edit of the edit phase writes at the current revision. Without it the page's
    own L sync reached the merging host after the peer's write and the host's line merge made the result
    (312 of 841 pairs in a check run), i.e. Way 1's host path inside a Way 2 measurement.

## Baseline check (`^pairs$` before and after)

Command (functional, no lock), from the worktree:

```
VITE_PEER_SIM=1 VITE_PEER_SIM_ONLY='^pairs$' corepack yarn vitest run --project bpmn-webview-browser \
  --silent=false apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts
```

- Before (origin/main 2c2e685f0, run 08:13): 2 tests passed, 18.2 s; `ourHost` same 57 pairs / 38 clean /
  38 placed / **0 misplaced**; apart 132/132/132/0; adjacent 172/172/172/0. Log h-logs/pairs-before.log,
  line h-logs/pairs-before.jsonl.
- After (head f88426493, run 08:58-09:03): 4 tests passed, 296.3 s. Small model `legacyTotals.ourHost`
  (the six old kinds): same **57 / 38 clean / 38 placed / 0 misplaced**; apart 132/132/132/0; adjacent
  172/172/172/0. Matches #2008's baseline ("0 misplaced, 38 of 57 same-element clean").
- Row identity: all 1444 old rows (19 x 19 pairs x 4 strategies) are present after; 6 differ, and only in
  the random ids bpmn-js gives an appended flow (`Flow_0k03ggr_di` vs `Flow_12pl9yq_di` in a `misplaced=`
  list); 0 differ once those ids are normalised (an inline python comparison of `(local, peer, strategy) ->
  (relation, outcome)` over both result lines; ids matching `(Flow|Activity)_[0-9a-z]{7}` replaced).
- Logs: h-logs/pairs-after-final.log (raw, 124 MB, mostly element-template stderr), result lines
  h-logs/pairs-after-final.jsonl, Q1/Q3 summary h-logs/pairs-after-final-q1.txt.

All-kind `ourHost` totals after (for the record, no baseline exists for them):

| Model | edits per side | same (pairs/clean/placed/misplaced) | apart | adjacent | imports checked | page s | merge+check s |
|---|---|---|---|---|---|---|---|
| small | 29 | 145/93/93/0 | 336/336/336/0 | 360/360/360/0 | 976 | 2 | 54 |
| gateway | 47 | 237/113/113/0 | 1264/1264/1264/0 | 708/670/670/0 | 2435 | 6 | 153 |
| lanes | 29 | 145/93/93/0 | 336/335/335/0 | 360/359/359/0 | 969 | 2 | 57 |

Edits per kind (small / gateway / lanes): move 4/6/4, rename 4/6/4, append 3/4/3, label 3/5/3, waypoint
3/5/3, extension 2/2/2, documentation 4/6/4, attribute 4/6/4, labelMove 2/6/2, extensionItem 0/1/0.

## Q1/Q3 of today's strategies on the new sets (h-logs/pairs-after-final-q1.txt)

Produced by `command python3 spike-3037/pairs-q1.py
h-logs/pairs-after-final.jsonl`. Sets as plan section 5 Q1 (script header names them). These are the
"today" lines the ways are compared with, not a verdict.

| Model | Strategy | D tasks kept | D events/gateways/flows kept | S peer wins | S mixed | S local wins | different-element misplaced |
|---|---|---|---|---|---|---|---|
| small | ourHost | 12/16 (75.0 %) | 8/22 (36.4 %) | 14/21 | 7 | 0 | 0 |
| gateway | ourHost | 14/18 (77.8 %) | 7/42 (16.7 %) | 26/35 | 9 | 0 | 0 |
| lanes | ourHost | 12/16 (75.0 %) | 8/22 (36.4 %) | 14/21 | 7 | 0 | 0 |
| small | pageRecipe | 16/16 | 22/22 | 0/21 | 13 | 8 | 99 |
| gateway | pageRecipe | 18/18 | 42/42 | 0/35 | 23 | 12 | 225 |
| lanes | pageRecipe | 16/16 | 22/22 | 0/21 | 13 | 8 | 96 |

Findings on today's merge (`ourHost`), which the old checks did not show:
- It keeps a **mixed value** on S pairs: doc/doc (both documentations kept, `documentation=neither`) and
  waypoint/waypoint (both bends in one list, `di.waypoint[]=neither`): 7 of 21 S pairs on small, 9 of 35 on
  gateway. `misplacedElements` passes them (placed=true).
- It refuses every rename/attribute pair (same start-tag line), so D tasks stop at 75-78 %.
- `edgesTouch=false` on 5 (small, lanes) and 7 (gateway) clean rows: the same count for lineMerge, liveHost,
  webCanvas, so it is in the line merges' shared append-and-move shape; not traced further.

`pageRecipe` is the upper bound of plan Q1 (the local edit's intent made again on the peer's text): it keeps
all D pairs and loses every S pair to a local or mixed value (a rename appends its marker to the peer's
name; a move adds both deltas). Its different-element misplacements are mostly `append` (new random ids,
neither side's) and relative moves. Its churn != 0 (89-199 rows) is the same: the appended elements' new ids.

## Timed runs: long-task observer

Under the soak lock (taken 08:39, released after both runs). Commands:

```
VITE_PEER_SIM=1 VITE_PEER_SIM_ONLY='^small-n4-P3s-ours$' VITE_PEER_SIM_SEEDS=1 VITE_PEER_SIM_DURATION_MS=20000 \
  corepack yarn vitest run --project bpmn-webview-browser --silent=false apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts
# same with '^medium500-n4-P3s-ours$'
```

| Run | local made / lost | imports | importMs p50 | crossings | long tasks (count / total / longest) | longest task per crossing | longest task per import p50 / max |
|---|---|---|---|---|---|---|---|
| small-n4-P3s-ours seed 1, 20 s | 7 / 0 | 18 | 9 ms | 0 | 0 / 0 / 0 ms | none | 0 / 0 ms |
| medium500-n4-P3s-ours seed 1, 20 s | 7 / 0 | 17 | 84 ms | 1 | 17 / 2382 / 151 ms | 111 ms | 141 / 151 ms |

Logs h-logs/timed-small-seed1-20s.log, h-logs/timed-medium500-seed1-20s.log. One seed, 20 s: a check that
the observer works, not a measurement. Note: the longest task overlapping an import (141 ms) is longer than
`importMs` (84 ms, parse start to `import.done`): the task that runs the import also draws after it.

## How to plug in (W1, W2)

### The strategy signature (W1)

```ts
// apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts:198
type MergeStrategy = (base: string, current: string, next: string)
    => Hunk[] | undefined | Promise<Hunk[] | undefined>;
// :205, theirs = current, ours = next; "alreadyMerged" -> [], "merged" -> one whole-text hunk, else undefined
function crossingStrategy(
    merge: (sides: CrossingEditSides) => CrossingEditMerge | Promise<CrossingEditMerge>,
): MergeStrategy;
```

Add one line to `mergeStrategies` in `loadSimulation` (spec :168-181), beside
`ourHost: crossingStrategy(shared.mergeCrossingEdit)`:

```ts
elementMerge: crossingStrategy(elementMerge.mergeCrossingElements),
```

with `elementMerge` loaded in the same `Promise.all` (e.g. `import("@miragon/bpmn-modeler-core/...")` or a
relative path to `BpmnElementMerge.ts`; extra fields such as `peerWon` are ignored by the adapter). The pairs
and the timed runs' offline merges (`VITE_PEER_SIM_MERGE=0`) both pick it up; rows, `sameElementByKinds`
and the Q1 script follow. A strategy that throws fails the test: catch and answer `undefined` for a refusal.

### A page strategy (W2)

```ts
// spec :1290
type PageStrategy = (pair: PagePair, page: PairPage) => Promise<PageResult>;
interface PagePair { opened: string; local: PairEdit; peer: PairEdit }   // PairEdit: kind, elementId, text, marker?
interface PageResult { text?: string; note?: string }                  // text undefined = refused; note -> row field `page`
interface PairPage {
    webview: WebviewUnderTest;
    importXML(xml): Promise<void>;        // bpmn-js importXML, past the host and the kernel's reload
    receiveFromHost(xml): Promise<void>;  // host.peerWrite(xml) ahead of the page's syncs on their way (they cross it),
                                          // waits for the kernel's import.done and for no message in flight
    makeEdit(kind, elementId, tag): void; // the pairs' own edit, on the live surface
    exportXML(): Promise<string>;         // saveXML({ format: true })
}
```

Add an entry to `PAGE_STRATEGIES` (spec :1292). Every page strategy runs once per (L, P) pair on the live
pairs webview, before it is disposed; its text joins the pair loop as one whole-text hunk on the peer's text
and gets every check of the other strategies. A real-path replay looks like:

```ts
pageReplay: async ({ opened, local, peer }, page) => {
    await page.importXML(opened);                       // fresh text; your recorder sees a non-reload import
    page.makeEdit(local.kind, local.elementId, "L");    // recorded by the kernel
    await page.receiveFromHost(peer.text);              // L's sync crosses P; the host drops it (pairs default)
    return { text: await page.exportXML(), note: replayOutcomeOf(page.webview) };
},
```

Measured with a stand-in strategy that does exactly this without any replay (removed before commit): all
841 small-model pairs ended as the peer's text, and the page phase took **272 s** for 841 pairs
(~325 ms a pair: the page's import throttle). Gateway has 2209 pairs per page strategy, so expect about
12 minutes there; limit models with `VITE_PEER_SIM_PAIR_MODELS`. `VITE_PEER_SIM_PAIRS_HOST_MERGE=1` makes
the pairs' host merge the crossed sync instead (plan's "line merge first, replay on refusal").

The "applied through" sequence: each `BpmnFileQuery` the emulated host sends carries
`appliedThroughSync` (`APPLIED_THROUGH_SYNC_FIELD`, emulatedExtensionHost.ts:61): the sequence (from 1, in
host order) of the last page `SyncDocumentCommand` the document held before that text, written or merged;
dropped syncs leave it unchanged. The host records it in `host.pushes` and numbers `host.syncs[i].sequence`.
Flush replies are not counted. The page side must count its own posted `SyncDocumentCommand`s from 1 to
compare; read the field in a test hook (`window` `message` listener) or from the message data, since the
protocol's `BpmnFileQuery` class does not declare it.

### Commands W1 and W2 run

From the worktree root, each prefixed with
`export PATH="$HOME/.nvm/versions/node/v22.23.2/bin:$PATH"; unset -f node corepack npm npx yarn 2>/dev/null; hash -r;`

```
# Q1/Q3 pairs, functional, no lock (all three models ~5 min with today's strategies, plus page strategies' time)
VITE_PEER_SIM=1 VITE_PEER_SIM_ONLY='^pairs$' [VITE_PEER_SIM_PAIR_MODELS=small] \
  corepack yarn vitest run --project bpmn-webview-browser --silent=false \
  apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts > pairs.log 2>&1
command python3 spike-3037/pairs-q1.py pairs.log [ourHost,elementMerge]

# Timed runs (under the soak lock), Way 2 with the host dropping (VITE_PEER_SIM_MERGE=0) or merging (default)
VITE_PEER_SIM=1 VITE_PEER_SIM_ONLY='^(small|medium500)-n4-P3s-ours$' VITE_PEER_SIM_SEEDS=0,1,2,3,4,5,6,7,8,9 \
  [VITE_PEER_SIM_MERGE=0] corepack yarn vitest run --project bpmn-webview-browser --silent=false \
  apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts > timed.log 2>&1
# read longestTaskPerCrossingMs, crossings, localLost, invisibleLosses, acceptLatency from each PEER_SIM_RESULT

# Harness unit specs
corepack yarn vitest run --project bpmn-webview apps/bpmn-webview/src/testing/
```

Each pairs log line `PEER_PAIRS_RESULT` holds per model: `controlsTouch`, `controlsLabelsFar`,
`controlWarnings`, `editsByKind`, `totals`, `legacyTotals` (six old kinds), `misplacedKinds`,
`sameElementByKinds[strategy]["<lkind>/<pkind> <class>"]` (pairs, refused, bothKept, clash winners by
property, misplaced, notDrawn, importWarnings, edgesBroken, labelsFar, churned) and `rows`.

## Checks run

| Command | Result |
|---|---|
| `corepack yarn vitest run --project bpmn-webview apps/bpmn-webview/src/testing/` | 13 files, 119 tests passed |
| `node_modules/.bin/eslint` on every changed file | 0 errors (16 pre-existing warnings in untouched files) |
| `tsc --noEmit -p apps/bpmn-webview/tsconfig.spec.json` | 0 errors |
| pairs before / after (above) | 2 / 4 tests passed |
| timed small and medium500, 1 seed, 20 s (above) | 1 test passed each |

Not run: the full `bpmn-webview` coverage gate (`corepack yarn workspace @miragon/bpmn-modeler-webview test`),
the repo lint (`corepack yarn lint`), knip, fitness. Not checked: whether `appliedThroughSync` survives the
page's own message handling (the page ignores unknown fields; W2 reads it in a hook), and the timed runs at
2000 nodes with the observer.

## Not checked or open

- `labelsNear` is never false for `ourHost` or `pageRecipe` on these models; its 20 px threshold was set
  from the fixtures' label gaps (7 px under events, 16 px above the gateway) and checked only on the
  controls and the spec cases. A move of 80 px with the label left behind gives a 23 px gap (flagged).
- The derived-label rule judges a moved-only label by its offset; a rename that wraps the label onto two
  lines moves its centre and would read as a label change on the renaming side, but that side also changed
  `name`, so it stays derived. Not seen in these models.
- The online Way 1 host (async `HostDocument.merge`, retry, Worker) is not built.

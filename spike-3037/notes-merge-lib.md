# Spike #3037, Way 1: `libs/bpmn-merge` as the host's merge for crossing edits

Read on origin/main 2c2e685f0 (2026-12-14). Every path below is under `libs/bpmn-merge/src/` unless it names another
workspace. Line numbers are of origin/main. Nothing was run; all claims are "read in code" unless marked otherwise.
Numbers marked "measured" come from the #2008 assessment comment (7517833768) or #3009, not from me.

## 1. Pipeline

Six stages, each a folder (`README.md` "Rules"; `architecture.spec.ts` enforces the import order).

| Stage | Entry point | What it does | Parses |
|---|---|---|---|
| classify | `computeMerge` (classify/service/computeMerge.ts:23-36) | Refuses unmergeable versions (classify/service/mergeVersions.ts:35-46: mixed engines, any parse warning, a root element or lane without id), snapshots each version via bpmn-diff `elementSnapshots`, classifies every element into a `MergeElement` | 3 (requireMergeableVersions) + 3 (snapshots) = 6 |
| decide | `MergeDecisions.from(result)` (decide/domain/mergeDecisions.ts:87-111) | Automatic side per resolved state (decide/domain/mergeDecisionsSides.ts:9-20), open conflicts, picks, closure over references (decide/domain/mergeDecisionsClosure.ts:29-49), dangling references, hand merges, `resolution()` incl. the layout side per element (mergeDecisions.ts:345-366) | 0 (pure; `mergeDecisionsPurity.spec.ts`) |
| sources | `prepareMergeSources` (sources/service/buildMergedSources.ts:27-66) | Parses again what the build needs: engine moddle, current/incoming snapshots, frames, flow orders, names, types, hand-merge texts | 3 (requireMergeableVersions again) + 2 (snapshots again) + 2 (sideLayout) + 1 (base frame, sources/service/documentFrames.ts:9-11) + 1 (base `elementTexts`, sources/service/handMergeTexts.ts:41-45, only when candidates exist) = 9 |
| build | `buildMerged` (build/service/buildMerged.ts:46-120) | Takes current's parsed tree as the frame, splices hand merges, assembles the semantic tree from the decided sides, rebuilds derived refs, assembles the DI from each element's layout side, runs layout repairs, serialises, checks | 2 (buildMerged.ts:63-66) + 1 + 1 snapshot run in `checkMergedXml` (build/service/buildChecks.ts:49, :57) = 4 |
| project | `mergePaneView`, `mergeNavigationOrder`, `mergeElementNames`, `mergePaneSteps` (index.ts:4, 40-43) | Merge view projections only | not needed for Way 1 (except `mergeElementNames` for a notice) |
| kernel | `mergeResult.ts`, `mergeElements.ts` | Vocabulary shared by all stages | - |

Plus "hand merge": `acceptHandMerge` (build/service/acceptHandMerge.ts:66-82) checks a user-merged element text and
calls `MergeDecisions.mergeByHand` (mergeDecisions.ts:322-334); the build splices it (buildMerged.ts:67, 129-169).

The core runs classify and sources side by side for the Git merge view
(libs/modeler-core/src/diff/service/mergeStages.ts:15-25).

Sizes (counted with `wc -l`, production `.ts`, no specs): kernel 288, classify 559, decide 2408, sources 597,
build 8912 (of which most is `build/domain/layout/`), project 511. 95 spec files.

## 2. Data model: per element, two dimensions, never per property

- Unit = "merge element": every root element, the diff's tracked elements (participant, collaboration, flow
  element, sequence/message flow, lane, data association) and text annotation, association, group, data object
  (kernel/domain/mergeElements.ts:9-23; libs/bpmn-diff/src/compare/domain/trackedElements.ts:8-28).
- Everything inside a unit that is no unit of its own is one blob: attributes (name, `camunda:*`, `zeebe:*`
  attributes), `documentation`, `extensionElements` with all children, event definitions, ioSpecification, condition
  expressions. They are "parts" by id only (kernel/domain/mergeResult.ts:95-96).
- Content key: `JSON.stringify([snapshot.content, parent, lanesKey])` (classify/domain/mergeElementOf.ts:60-72).
  `content` is the unit's serialised XML without child units and without derived refs (incoming, outgoing,
  flowNodeRef, boundaryEventRefs) (libs/bpmn-diff/src/snapshot/domain/elementSnapshot.ts:12-15). Any change
  anywhere in that blob, or a parent or lane change, changes the key.
- `state` from the three keys (classify/domain/mergeClassification.ts:19-31): both changed and keys differ ->
  `bothChanged` (a conflict, kernel/domain/mergeResult.ts:17-27).
- Layout is a second, separate dimension: `layout` = canonical JSON text of every DI element that draws the unit
  (shape/edge with bounds, waypoints, nested `BPMNLabel` with its bounds, colour attributes, plane)
  (libs/bpmn-diff/src/snapshot/domain/diagramLayout.ts:26-79, 86-112). `place` = only the shapes' bounds, no label,
  no colour (diagramLayout.ts:54-58). `moved` compares `place` (mergeClassification.ts:46-60).
- Layout is never a conflict: `layoutStateOf` gives `unchanged | takenFromCurrent | takenFromIncoming |
  bothChanged` (mergeClassification.ts:33-44). Note: with a base, two sides that changed the layout to the *same*
  value are still `bothChanged` (changeState(true, true), mergeClassification.ts:35-39, 90-93).
- `ElementVersion` per side: parent, container, lanes, references (with property names), parts, drawn, plane
  (kernel/domain/mergeResult.ts:87-104).

## 3. DI (bounds, waypoints, labels)

- One side's whole drawing per element. `layoutSidesOf` (decide/domain/mergeDecisionsLayout.ts:47-92) picks a side per drawn element: lane blocks first, else
  `preferredLayoutSideOf(element.layout, leader)` (kernel/domain/mergeResult.ts:48-51): the only changer, or for
  `bothChanged` the layout leader, else **current**. Containers settle first, flows follow their ends
  (mergeDecisionsLayout.ts:94-140).
- Leader = a side that moved more than half of the shapes and more than the other (mergeResult.ts:58-71).
- The build copies that side's shapes and edges as they are (build/domain/diagramMerge.ts:22-80), then repairs
  spots "neither side drew" (layout repairs, build/domain/layout/layoutDrawingRepair.ts:20-48; buildMerged.ts:86-94):
  places shapes beside neighbours, stacks lanes, moves shapes into containers, moves overlapping shapes, re-routes
  flows that end off their shapes.
- A `layoutChangedByBoth` note names elements whose DI both changed differently and the kept side
  (build/domain/buildNotes.ts:165-203).
- Consequence: any two DI edits of one element lose one: move vs label move, move vs colour, waypoints vs flow label
  move, move vs resize. A rename of an event or gateway changes its external label's bounds, so move vs rename loses
  one there too (measured for an end event, assessment comment; #3009 "Not this bug").
- #3009: a task's first rename in bpmn-js adds an empty `<bpmndi:BPMNLabel/>`; the canonical layout keeps it as
  `{type: "bpmndi:BPMNLabel"}` (diagramLayout.ts:102-103, 107-111), so the rename counts as a layout change and
  current's layout wins. In the crossing mapping below current is theirs (the peer), so a peer's first rename drops
  our move. #3007 stops our modeler writing the label; a peer's bpmn-js still may (designIQ's modeler: not checked).
  Fix proposed in #3009: leave an empty `BPMNLabel` out of the canonical text in `diagramLayouts`. That is in
  libs/bpmn-diff, about 5 lines, and helps the Git merge too.

## 4. Where it asks the user

| Surface | Code |
|---|---|
| Open conflicts (states `bothChanged`, `bothAdded`, `removedAndChanged`, `changedAndRemoved`, plus `danglingReference`) | `openConflicts` mergeDecisions.ts:118-123, 448-462 |
| Build refuses while any is open | `resolution()` throws, mergeDecisions.ts:345-351 |
| A pick blocked by what it would have to change | `blockedBy`, decide/domain/pickOutcome.ts:41-55; closure mergeDecisionsClosure.ts:29-49 |
| A pick that would drop a hand merge | `handMergesAtStake`, pickOutcome.ts:57-69; mergeDecisions.ts:415-417 |
| Keeping an element the other removed: flows and boundary events offered, not taken | `connectionsLeftOut` / `boundaryEventsLeftOut`, mergeDecisions.ts:207-261; `pickWithRemoved` 264-267 |
| A hand-merged text refused | `HandMergeRefusal`, decide/domain/handMerge.ts:38-60 |
| Build notes the merge view lists for review | build/domain/buildNotes.ts (`restoredWithoutRemovedWith` :95-122, `layoutChangedByBoth` :188, `flowNotDrawn` :75) |
| Unmergeable input | `MergeRefusal` (classify/service/mergeVersions.ts:30-97), `mergeRefusalOf` exported (index.ts:37) |
| Checks of the written file fail | `checkMergedXml` refuses (build/service/buildChecks.ts:39-63) |

## 5. A rule that decides without asking, without a mode switch in `decide`

The whole decision API is public and needs no flag: a policy outside the library can do what the merge view's user
does. Hooks:

1. **Content, element level**: loop `decisions.openConflicts` and call `pickWithRemoved(id, "current")` (peer wins,
   brings back the flows and boundary events the other side removed with it, mergeDecisions.ts:225-267). This
   alone reproduces Stage A's rule at element granularity. The "restored a deleted task without its flows" result
   of the assessment is what plain `pick` does by design (`restoredWithoutRemovedWith` note, buildNotes.ts:95-122);
   `pickWithRemoved` avoids it, except for a flow whose other end is not in the result (mergeDecisions.ts:248-252).
   Which call the assessment's harness used: not checked (inferred from the note).
2. **Content, property level**: the hand merge is the hook. After `pick(id, side)`, a text that merges the three
   element texts per property goes through `acceptHandMerge(sources, decisions, id, side, text)` (index.ts:15;
   acceptHandMerge.ts:66-82) into `mergeByHand`. `decide` is unchanged. Constraints:
   - Only elements in `sources.handMergeTexts`: same type on all three and three pairwise different shown texts
     (sources/service/handMergeTexts.ts:32-39, 49, 60-66). A lane or parent change against a property
     change leaves the mover's content equal to base, so the element has no hand-merge texts and cannot go this way.
     Workaround: `handMergedVersionOf` (acceptHandMerge.ts:90-140, not exported from index) + `mergeByHand`
     directly, which only needs the pick (mergeDecisions.ts:322-334). One export.
   - The picked side fixes structure: a text whose edge ends, host or process ref differ from the picked side's is
     refused (`changesStructure`, mergeDecisions.ts:329-331; mergeDecisionsHandMerges.ts:113-133); parent and lanes
     come from the picked side (`version: {...sideVersion, …}`, acceptHandMerge.ts:133-137). So the policy must pick
     the side that changed structure (reconnect, lane, parent, host) and hand-merge the other side's properties
     into it; if both changed structure, peer wins.
   - The text must be in the build's exact spelling: `asTheBuildWrites` refuses a text that does not write back
     byte-identical (acceptHandMerge.ts:232-255, `writtenBack !== text`). A merger must canonicalise its output
     (e.g. through `cutElementText`, sources/service/handMergeText.ts:60, not exported) or build it on moddle objects.
   - A container (process, sub-process, participant, lane …) merges only its start tag, documentation and extension
     elements (`ownAttributes`, decide/domain/handMerge.ts:4-13; sources/domain/handMergeSplice.ts:22-45).
3. **DI, property level**: there is no hook. The layout side is not pickable; `resolution()` computes it
   (mergeDecisions.ts:356-362) from `element.layout` and the leader. Without touching `decide`, the only place is a
   pre-pass on the texts: for each element whose DI both changed, merge the DI per property (shape bounds x/y vs
   width/height, label bounds, waypoints, colours) and write the merged DI into both theirs and ours before
   `computeMerge`. Both then hold the same drawing, layout stays `bothChanged` (section 2) and either side gives the
   merged DI. A post-pass on the built text is wrong: the build re-routes flows against the shape position it took
   (layout repairs), so moving the shape afterwards leaves flows off it.
   The external-label rule (events, gateways, flow labels) is geometry, not a per-property merge: renamer's label
   size, centred where the renamer's label sits relative to its shape, shifted by the mover's delta. Whether a
   waypoint change by bpmn-js also moves a flow's label: not checked.
4. **Layout repairs**: the build moves shapes neither side moved. `buildMergedWith` takes the planners
   (buildMerged.ts:53-58) but is not exported from index. Whether collaboration wants the repairs: open question
   (flow re-routing after two moves of a flow's two ends needs them).

Crossing mapping: `current` = theirs (the document's text, CrossingEditMerge.ts:72, also the frame and the default
layout side), `incoming` = ours (the page's text). Peer wins = pick `current`.

## 6. Cost

- 19 full moddle parses per merge (6 + 9 + 4, table in section 1). This matches the 19 measured at 2000 nodes
  (assessment). Duplicates: `requireMergeableVersions` runs in both `computeMerge` and `prepareMergeSources`
  (computeMerge.ts:24, buildMergedSources.ts:28), and current/incoming are snapshotted twice
  (computeMerge.ts:26-30, buildMergedSources.ts:33-36). One entry point that shares them saves 5 parses and 2
  snapshot runs (19 -> 14). This is #2730's parked item B4.
- Each snapshot run serialises every unit twice (libs/bpmn-diff/src/snapshot/service/elementSnapshots.ts:88-89):
  6 runs per merge (3 classify, 2 sources, 1 check). At 2000 nodes with roughly as many flows that is tens of
  thousands of `toXML` calls. Whether parses, per-unit serialisation or layout repairs dominate the 2.7-3.1 s:
  not measured.
- Every `createDocumentModdle` also SAX-scans all three texts for namespace declarations
  (libs/bpmn-diff/src/parse/service/documentModdle.ts:17-31): once per snapshot run and per moddle (about 9 scans
  of 3 texts). Not counted in the 19.
- Measured (assessment): 0.7-0.8 s at 500 nodes, 2.7-3.1 s at 2000, in one event-loop block. On the extension host
  that stalls every extension (inferred). The host retries a merge up to 3 times when the document moves
  (libs/modeler-core/src/editorSession/service/CrossingEditMerge.ts:18, 70-83), so a worst case is about 9 s at
  2000 nodes (inferred).
- Hand merge per element adds a few parses of a single element's text (acceptHandMerge.ts:143-184, 232-274): small.
- Mitigation: run Way 1 only when the line merge returns `sameLines` (libs/shared/src/textMerge/domain/crossingEdit.ts:29-34,
  45-56). The crossing simulation found 57 of 361 pairs on one element (epic Results 2026-12-14 evening), so it
  would run on those only.

## 7. Known defects and limits

- #3009 (open): move lost against a first rename when the renamer is current, i.e. the peer (section 3).
- External labels: rename vs move of an event or gateway always loses one layout (assessment, measured for an end
  event; gateway inferred).
- Restored task without its flows: plain `pick` keeps an element without the flows the other side removed with it
  (buildNotes.ts:95-122); the policy must use `pickWithRemoved`. No issue filed for it (searched, none found).
- Rename vs property change of one element conflicts (measured, assessment), because the key is the whole element
  (mergeElementOf.ts:62-66).
- Any parse warning in any version refuses the whole merge (mergeVersions.ts:77-96, computeMerge.ts:45-49
  `rejectWarnings: true`). A peer text with an unknown extension attribute that the engine moddle warns on refuses.
- The build writes the whole file through moddle with `format: true` (buildMerged.ts:95). A text that is no moddle
  fix point (designIQ formatting, CRLF, #3121) comes back reformatted everywhere: a whole-text write into the room.
  Whether designIQ's texts are a fix point: not checked.

## 8. Answers

**Can it merge two changes of different properties of one element today?**

| Pair | Today | Why | With the policy + hand-merge hook | With a DI pre-pass |
|---|---|---|---|---|
| rename vs property (both semantic) | no: `bothChanged`, open conflict | one key per element (mergeElementOf.ts:62-66) | yes, if the two touch different attributes or different body lines | - |
| move vs rename, task (internal label) | yes, except #3009 (peer's first rename drops our move) | content and layout are separate dimensions | yes | yes, with the empty-label fix |
| move vs rename, event/gateway (external label) | no: label bounds change on rename -> layout `bothChanged`, current's whole DI wins | diagramLayout.ts includes the label | rename kept, label size or move lost | yes, with the label rule |
| label move vs shape move | no: same DI blob | diagramLayout.ts:26-79 | no | yes if label and shape bounds are merged apart (the mover drags its label along; needs the label rule) |
| lane/parent change vs rename | no: lanes and parent are in the key | mergeElementOf.ts:62-66 | yes only via `handMergedVersionOf` + `mergeByHand` (texts are missing, section 5.2) | - |
| reconnect vs rename of a flow | no | sourceRef/targetRef are in content | yes if the policy picks the reconnecting side | - |
| colour vs move | no | colour is in `layout`, not in `place` | no | yes |

**Same-property cases that never merge** (in any representation, so peer wins and the user is told):
- the same attribute changed to two values: rename vs rename, the same assignee, condition, documentation, the same
  extension property (with a line-level body merge also two properties written on one nested line, a limit of the
  prototype, not of the model);
- the same DI value: move vs move, resize vs resize, waypoints vs waypoints of one flow, label move vs label move,
  colour vs colour;
- the same structure: both reconnect one end differently, both move one element into different lanes, parents or
  hosts;
- delete vs any change of the element (`removedAndChanged`/`changedAndRemoved`): one must win;
- a type change (replace) vs any change: no hand-merge texts across types (handMergeTexts.ts:34-37, 49). Whether
  bpmn-js keeps the id on replace: not checked.

**Smallest prototype of Way 1** as `mergeCrossingElements(base, ours, theirs): Promise<{text, peerWon[]} | {refusal}>`,
outside `libs/bpmn-merge` (for instance a service beside `CrossingEditMerge` in modeler-core, which already depends
on it), using only the public API:

```ts
const versions = { base, current: theirs, incoming: ours };
let result, sources;
try { [result, sources] = await Promise.all([computeMerge(versions), prepareMergeSources(versions)]); }
catch (error) { const refusal = mergeRefusalOf(error); if (refusal) return { refusal }; throw error; }
const decisions = MergeDecisions.from(result);
const peerWon: string[] = [];
for (let round = 0; round < MAX_ROUNDS && decisions.openConflicts.length > 0; round++) {
    for (const conflict of decisions.openConflicts) {
        if (conflict.state === "bothChanged" && (await mergedPerProperty(sources, decisions, conflict.id))) continue;
        const outcome = decisions.pickWithRemoved(conflict.id, "current");
        if (!outcome.applied && !decisions.pickWithRemoved(conflict.id, "incoming").applied) return { refusal: "undecidable" };
        peerWon.push(conflict.id);
    }
}
if (!decisions.canBuild) return { refusal: "undecidable" };
return { text: (await buildMerged(sources, decisions)).xml, peerWon };

// mergedPerProperty: pick the side that changed structure (edge ends, host, lanes, parent), else "current";
// 3-way merge the three texts of sources.handMergeTexts.get(id): root attributes by name, body by
// lineMergeOf (libs/shared); canonicalise; acceptHandMerge(sources, decisions, id, side, text).applied.
```

Estimate: orchestrator and policy about 60 lines; the per-property element merger about 100 (start-tag attributes
by name, body by the existing line merge, canonicalisation); together about 160 lines plus specs, 0 lines changed in
`libs/bpmn-merge` (one export, `handMergedVersionOf`, if lane/parent vs property pairs must merge). The DI pre-pass
with the external-label rule adds about 150 lines and 3 parses; the #3009 fix about 5 lines in libs/bpmn-diff.
Full Way 1: about 300-330 lines. These are estimates, nothing was written.

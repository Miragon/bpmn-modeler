# Routes and labels in a crossing edit

- Status: accepted
- Last reviewed: 2026-12-22

## Context

The line merge of [Crossing edits](crossing-edits.md) keeps two edits that changed different
lines. A move of a task rewrites the waypoints of every flow at it, so a move at one end of a flow
crossing a move at its other end, or a bend of the flow, changed the first and the last waypoint
lines apart: the line merge joined them into a route neither person drew, its ends still on their
shapes, and every gate rule admitted it (18, 21 and 16 of the pairs on the small, gateway and lanes
models of the crossing simulation). That is a silent loss.
[#3037](https://github.com/Miragon/bpmn-modeler/issues/3037) decided on 2026-12-16 that a route
bpmn-js re-laid only because an end moved is no edit of the flow: the two people edited different
elements, and both edits should be kept as one modeler shows them.

## Decision

### Routes

Where both sides changed a flow's waypoints and one of them only moved an end, the merge writes
the route one bpmn-js lays after both edits (`crossedRoutesOf`, `routeSidesOf`):

- **Move × move**, one end each: the peer's move first, then ours, as the host orders the writes.
- **Move × bend**: the bend first, then the move re-lays the bent route. That is the peer first
  where the page moved, and the page first where the page bent: a bend in a text is a waypoint
  list, not an operation that could be replayed after the move.
- **Bend × bend** stays `sameProperty` ([gate](crossing-edits.md#decision)), as does a route both
  changed without a move; a move of the same end by both sides clashes on its `Bounds` line and
  stays `sameLines`.
- **A side that moved an end and bent the flow too** keeps its bends where its route is the kept
  one (move × move, the peer's). Where its move is the one re-laid, the merge lays that move alone
  on the base route as well; a route of that side's that differs (±1 px) holds a bend the re-lay
  would drop, and the flow is not derived.

The derived route is written into all three texts, in each side's waypoint format, before the line
merge, so the merge holds it as no side's change. The gate refuses as `invalidMerge`, with the
notice, a merge whose `routesNotDerived` names a flow:

- **A bend the layout drops.** A bend point a side drew that the laid route misses by more than
  1 px: bpmn-js's `removeOverlapping` takes a bend that lies on a straight segment after the move,
  and the merge would lose it silently. So does a re-laid side that also bent the flow. Where the
  kept side moved an end too (move × move, the peer), a point its move alone lays on the base route
  is no bend, and a right-angled corner counts only where the laid route no longer runs along a
  segment it bounds between two inner points, or, for the one corner between the route's ends,
  along either of its segments: several moves in one change lay such corners as well, and re-laying
  the other end only slides them (`bendsDropped`).
- **A route that cannot be laid.** A reconnected flow, a resized end, one side moving both ends,
  an end missing in the base, a boundary event's flow, a message flow or another non-sequence flow,
  or an end that does not dock.

A derived route is what bpmn-js writes, not a repair: "refuse rather than repair" in the gate still
holds for a list or route nobody would have drawn.

### Placement

The plan and the write are pure, in `libs/shared`'s `textMerge/domain/`. The re-lay needs
bpmn-js's layouter and cropping, which load diagram-js and are not pure, so it sits behind
`FlowRouteLayoutPort` (`textMerge/port/`), synchronous because it is geometry only. The service
`mergeCrossingEditDerivingRoutes` (`textMerge/service/`) reads each text once, lays each route and
each side's move alone once, and hands the gate the flows it derived and those it could not.
It is exported from `@miragon/bpmn-modeler-shared/crossingEdit`, not the root entry, which must
stay pure ([domain imports](role-folders.md#domain-imports)).

There is one adapter, `BpmnJsFlowRouteLayout` in the core's
`modeler/bpmn/adapter/out/crossingEdit/upstreamInternals/`: the docking bpmn-js takes on import,
the moved anchors, `BpmnLayouter` and `CroppingConnectionDocking`, built with stand-ins
([private upstream APIs](dependencies.md#private-upstream-apis)). `BpmnEditorFeature` composes it
with the gate in `CrossingEditPorts`, where the core counts revisions (VS Code, the standalone app).
The browser specs' emulated host imports the same class through
`@miragon/bpmn-modeler-core/flowRouteLayout`, a devDependency of the BPMN webview, so the crossing
simulation measures the core's rule.

### Labels

A merged label counts as kept where it lies where one bpmn-js lays it after playing both edits,
±1 px, its place (centre x and top) and its size judged apart (owner, 2026-12-17, as decision 1
reads routes). Every label of a merged text is judged, not only those one side moved: a checker
that judged a label only where a side moved nothing else missed 11 of 17 planted 6 px shifts in
#3037's fuzz. A merge that cannot reproduce bpmn-js's label refuses with the notice
([labels](element-level-merge.md#decision)); the line merge's own far labels, a rename that adds a
label crossed by a move, stay report-only
([#3181](https://github.com/Miragon/bpmn-modeler/issues/3181)).

## Enforcement

- `derivedRouteOracle.browser.spec.ts`, on every PR that touches the BPMN webview, the core, the
  shared library or `yarn.lock`: one bpmn-js plays both edits of every move and bend pair at the
  ends of each flow of three models, also with one side moving an end and bending the flow or moving
  an end twice, and a seeded fuzz of one edit per side; the merged route equals the played one ±1 px
  or the gate refuses it, never differs, never leaves its ends, never drops a bend a side drew. No
  repeated move is refused for a bend, the one-edit pairs' count of identical routes is pinned, and
  the fuzz's share may not fall below 90 %.
- The timed and stepped crossing simulation judges each route a merged write derived by the same
  rule (`playedRoutes.ts`), played from the merge's three texts, as those runs have no pair of edits
  to replay; `derivedRouteOracle.browser.spec.ts` holds that play to the one that makes the edits. A
  bend is kept, lands with that write and leaves its edge not misplaced only where the route is the
  play's and still holds every bend a side drew. The play alone does not decide, as it lacks
  the bends the gate has to refuse (Decision): those bpmn-js drops, and those of a re-laid side.
  What counts as a bend left out is the gate's own `bendsDropped`, as a second definition reported
  the corners two moves of one end lay; so these runs do not check that rule, the oracle spec does,
  with the bends taken from the edits.
  Otherwise a local bend is a silent loss, which fails the run, and the edge is held to the two
  sides' routes.
- `crossingBpmnEdit.cases.json`, which the core's gate and the emulator's both answer.
- `crossedRoutes.spec.ts` and the adapter's spec, with the routes bpmn-js lays as values.
- The repo-level architecture spec: the domain imports no bpmn-js, without an exception.
- The label acceptance check ([#3182](https://github.com/Miragon/bpmn-modeler/pull/3182)): the pairs
  and the seeded fuzz judge every merged label against the play, nightly too, and fail where the
  element merge ([Merging crossing edits per element](element-level-merge.md)) writes one off.

## Alternatives rejected

- **Copying bpmn-js's layout modules** (about 800 lines) into `libs/shared`: the derivation would
  drift from the bpmn-js that draws the result.
- **Refusing every route pair with a notice**: decision 1 of #3037 counts these as edits of
  different elements, which the merge keeps.
- **The literal peer first for bend × move**: 130 of 426 cases differed from what a person sees
  after bending and then moving.
- **Deriving in the gate**: it would read the texts about eleven more times per merge.
- **A copy of the adapter in the emulator**: the simulation would measure its copy, not the core.
- **The adapter in `libs/shared`**: the shared library would depend on bpmn-js for every consumer
  of its domain.

## Costs

- A derived route is neither side's text: its waypoints are bpmn-js's, which a peer on another
  bpmn-js version may lay otherwise.
- About 3 % of the route pairs in the oracle's fuzz are refused for a dropped bend, and about 1–2 %
  more stay `sameLines` (a gateway's two flows rewritten on one line). A re-laid side that also
  bent the flow is refused: its bend was drawn on its own moved route and cannot be replayed.
- A merge that derives a route takes about a fifth more than a clean merge of two renames at 500
  nodes and a sixth more at 2000 (CPU time, 2026-12-18); a merge without a crossed route reads the
  route lines of two texts, a few ms at 2000 nodes (`BpmnCrossingEditRules.cost.spec.ts`).
- The adapter adds about 30 KB to the VS Code extension bundle and 72 KB to the IntelliJ bridge
  binary, which bundles the core but never composes the merge.
- Each bpmn-js or diagram-js bump can move a deep import or change a laid route; the oracle fails
  then, which may hold a security bump until the adapter follows.
- A text does not tell a dragged segment from the corners several moves of one end laid: 3 to 4 %
  of the moves crossing two or three moves of the other end are refused although no bend was drawn,
  none that crosses a single move. Counting every corner refused a sixth to a quarter of them;
  counting none let every dragged segment go silently.
- Where the peer moved one end and bent the flow, and bpmn-js would not dock that move alone, its
  bends cannot be told from the points the move laid, and the merge writes the route without a
  notice; the simulation names such a bend in `bendsDropped`.
- Flow labels are not derived. A shape's external label is merged by lines, or, where both sides
  changed it, by the element merge's label rule, only in its default place
  ([Merging crossing edits per element](element-level-merge.md)).

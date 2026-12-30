# Merging crossing edits per element

- Status: accepted
- Last reviewed: 2026-12-27

## Context

The line merge of [Crossing edits](crossing-edits.md) keeps two crossing edits only where they
changed different lines. Two edits of different properties of one element often share lines: a
rename and an attribute on one start tag, a rename that re-measures an external label against a
move that moves it. Spike [#3037](https://github.com/Miragon/bpmn-modeler/issues/3037) measured
that the line merge drops 22–25 % of such task pairs and 64–83 % of the event, gateway and flow
pairs, and that a merge per element behind the line merge keeps them (E2). The owner took it as a
conditional go on 2026-12-17: a label counts as kept where it lies where one bpmn-js lays it after
both edits (±1 px), as [routes](crossing-edit-geometry.md) are read, and the merge refuses with the
notice wherever it cannot reproduce bpmn-js. The frame stays: the host is the authority, no
operational transformation of our own, no second CRDT.

## Decision

Only where the line merge (with its derived routes) refuses with `sameLines`, `mergeCrossingEdit`
merges the texts element by element (`elementKeyedMerge`, `libs/shared` `textMerge/domain/`). A
merged result goes through the unchanged gate; every refusal stays `sameLines`, so the notice is
the same-lines one. The line merge's put-back clash, a move crossing a delete, reaches it too, and
it refuses that delete against a change of the element like any other.

- **Nodes by id.** Each text is read as a tree of nodes keyed by `id` (`elementNodeTree`), one
  element or DI node per line as our modeler writes a model, on the owner rule the gate's element
  rule reads too ([Reading a text for a crossing merge](crossing-edit-reading.md)). A node one side changed is taken from
  that side; a node our side added goes where the line merge places it in its parent; the peer's
  order and quoting stand. A node both changed is merged by line inside it; where both replaced its
  start tag, or a shape's label bounds, that line is merged tag by tag (`mergeTagLine`): an
  attribute one side changed is that side's, one our side added goes last, one it removed is
  dropped. Any other line both changed is refused: a line without an id (a property, a parameter,
  a header) has no identity, so its two edits may be edits of two different entries. A node both
  added differently is refused too.
- **One property, several attributes, children or lines.** Attributes the properties panel sets as
  one property (`ONE_PROPERTY_ATTRIBUTES`: an implementation, a form, a callee, each with the
  binding, version and tenant it is resolved by, as the panel clears them all when the type
  changes), children an element holds once (`heldOnceKind`: an event definition, a loop, a timer,
  a script, an extension block) and a text that runs over lines (`textRanges`: a script, a
  condition, a parameter's value) are one value: both sides changing it differently is the same
  property and refused, so the peer's stays. The line merge refuses such a text by the same rule
  ([Crossing edits](crossing-edits.md#decision)), so it never reaches this merge as two clean hunks.
- **Geometry is one value.** A shape's bounds, an edge's route and an edge's label are never mixed
  coordinate by coordinate; both changed differently is the same property. A label one side added
  or removed is refused where the other side changed the bounds or route it belongs to.
- **Labels: reproduce bpmn-js or refuse** (`mergedLabelBounds`). A shape's external label both
  sides changed is merged only where it lies in bpmn-js's default place on all three texts: below
  its owner, centred (±1 px), at one offset. bpmn-js moves such a label with its owner and
  re-measures it around its centre, keeping its top, so the merged label is the side that measured
  it last (the renamed side, else the one side whose size differs from the base: a documentation or
  attribute edit re-measures it) moved with the owner to the merged owner. Anywhere else bpmn-js
  places a label adaptively (above an event, beside a gateway) or the user moved it, which a text
  merge cannot replay: refused. So are a resized owner, an owner whose bounds cannot be read, a move
  off whole pixels (diagram-js rounds every move), two renames and two different re-measures.
- **Comments, CDATA sections and processing instructions are text of the node they stand in.**
  bpmn-js writes none, but hand-written Camunda 7 models hold CDATA scripts and agents leave
  comments, and either may hold text like tags (`a < b`, `<task id="…">`). The tree is read on the
  text's lines as read ([Reading a text for a crossing merge](crossing-edit-reading.md),
  `elementNodeTree`'s `masked` lines), so markup inside a section is text
  and a section's lines are lines of the node around them, an element after a section on its line
  included; a section refuses only the node that holds it, not the document
  ([#3222](https://github.com/Miragon/bpmn-modeler/issues/3222)). A section whose lines fall into
  two nodes (one that starts after a task's `/>` or `</task>` and ends in the parent) makes the
  text unreadable, as any section did before: each side's edit of one part would merge into a mix.
  A node one side changed is taken from that side as any other. A node both changed is merged on
  its masked lines, every rule above reading them, and each section line is put back where the
  base had it (`mergedAroundSections`); where either side changed, added, removed or reordered a
  section line of that node, the edits touched it and are refused: a section has no id that tells
  whose edit is whose. So a rename against an attribute of a task holding a CDATA script merges; either against
  a change of the script does not.
- **Refused**, as `sameLines`: an element one side deleted and the other changed, its subtree
  included; the same property changed differently; a changed id of an element a DI node draws
  (`renamedBpmnIds`); a section both sides' edits of its node touched; a text with an id twice, a
  section split over two nodes, a line that opens an element after a section, tags that do not
  balance, or markup the parser may read otherwise. A tag over lines and a DI node without an id
  stay lines of their owner, as the gate reads them finer. A changed id of another element (a message, an error, a form field) reads as a delete
  and an add; a reference left to the old id is the gate's to refuse.

## Enforcement

- `elementKeyedMerge.spec.ts`, `elementNodes.spec.ts`, `tagAttributeMerge.spec.ts` and
  `labelBoundsMerge.spec.ts`, the label cases with the bounds one bpmn-js wrote in #3037's fuzz,
  among them the two it placed above an event, which are refused.
- `crossingBpmnEdit.cases.json`, which the core's gate and the emulator's answer, among them a
  rename against an attribute beside a CDATA script, beside a comment between two elements and on
  the task that holds the script (merged), and against a change of the script or the comment
  (refused); the page's side as moddle exports it, without comments and with the script escaped,
  against a peer's comment added (merged) or a peer's change of the node holding the CDATA
  (refused); and a comment split over two nodes, each side changing one part (refused).
- The crossing simulation's pairs and seeded fuzz, nightly too, tell the element merge's path apart
  by `byElement` on the merge and fail where it writes a label off one bpmn-js playing both edits
  (±1 px, [#3182](https://github.com/Miragon/bpmn-modeler/pull/3182)), where any write loses or
  mixes a property of an element both sides changed, or where a delete against a change of one
  element is written (`elementMergeViolations`). The pairs report the D, S and different-elements
  lines per model. On the element merge's path the pairs judge a label only against the play, not
  against either side's text. The fuzz's model holds a CDATA script with text like tags and three
  comments with tags in them (in the process, the sub-process and the plane), written back into
  each side's text and the play's, as a peer that keeps them writes them; in about half the cases a
  side also changes, moves, splits or adds a section, and the run fails where a written merge holds
  a section no side holds or lacks one a side alone changed. On seeds 1–3 the element merge writes
  24, 24 and 27 cases where the whole-document refusal wrote none, none with a lost or mixed
  property or section.
- The fuzz's property-edit test plays every pair of edits of one element, both ways, on a model of
  its own: an implementation, a decision, a callee and a form with their version bindings, a script
  edited by line, an event definition, a rename and an attribute, each side also setting another
  attribute of the start tag so the element merge decides, and each pair with a script or condition
  edit once more unmarked, for the line merge, a script also with an insertion that starts the
  other side's. It fails on a lost or mixed property;
  its judge keeps its own copy of the groups, so a gap in the merge's list shows there. The rule
  for children held once is pinned by the unit tests alone: bpmn-js writes a second event
  definition at the point of the first, where two insertions are refused anyway.

## Alternatives rejected

- **The element merge first**, before the line merge: it would rewrite merges the line merge makes
  today and need its own acceptance lines; not run.
- **An element merge with `libs/bpmn-merge`'s rules**, re-serializing the document: too slow at 500
  and 2000 nodes, and it reverted a peer.
- **Replaying the page's own edits after the import**, alone or behind the line merge: few edit
  kinds replay, it overrode a peer's label or route, and it needs a host verdict per sync and an
  "applied through" acknowledgement on all four hosts.
- **Placing a label by its owner's and its own move** (E2's first rule): it took the other side's
  size and anchored labels bpmn-js had put above their event 13.5 px off.
- **Asking bpmn-js for the label after both edits**, through a layout port as
  [routes](crossing-edit-geometry.md) are derived: it would cover the labels bpmn-js places
  adaptively (above an event, beside a gateway) and the gateway rows under Costs, but it needs
  the text measure in the host and a label adapter in the core and the emulator; not built yet.

## Dropping only the part that clashes

A page sends several edits in one sync after a burst, a slow import or a `git pull`, and one clash
used to drop them all. Where a merge is refused for what the edit holds (`sameLines`,
`sameProperty`, `invalidMerge`), the host now takes the edit apart into units (`editUnitsOf`),
drops those that do not merge alone and merges the rest (`editInParts`,
[#3269](https://github.com/Miragon/bpmn-modeler/issues/3269)).

- **A unit is what is broken apart otherwise.** The host sees texts, not commands, so it derives
  the units from what the edit changed: a DI node counts for the element it draws, an undrawn
  child for the drawn element around it. Two changed elements join where the edit wrote or removed
  a reference between them, added or deleted one around the other or moved one into it, and, where
  both were redrawn, where one names or holds the other, where one is the pool or lane of the
  other, or where both moved by the same distance. So an append keeps its flow and source, a delete
  its flows, a move its routes, a boundary event its host.
- **Unclear means whole.** A text the tree reader cannot place, a change of the definitions, a
  diagram or a plane, or units that merge alone but not together: the sync is dropped as before.
- **The rest is an edit like any other.** It is the base with the kept units, so it passes the same
  merge and the same gate, and no rule had to be loosened. The units are tried by their texts
  first and through the gate only where that finds no part to keep. Only units the document's
  change can touch are tried, at most eight; a unit past them is dropped and named.
- **Both hosts of the rule.** The core and the emulated host drive the same generator, so the
  simulation measures the core's rule.
- **What it reads as.** `PartialMerge`: the document holds a part of the sync, so its text is pushed
  like a merged one, and the lost part is reported like a refused merge. A save flush counts it as
  not safe, as an edit is missing from the document.
- **A gesture is no unit.** Ten pasted elements that do not refer to each other are ten units: a
  clash with one leaves nine. Joining all elements an edit added would drop work that merges, and
  the host cannot tell a paste from ten single adds.
- **Comments.** The page's export drops them, which is no edit: a comment in an unchanged element
  belongs to no unit and stays in the document.

Costs: a refused sync blocks the host thread longer, as its units are tried: at 2000 nodes up to
about a second where eight are tried, and a few seconds where only the gate refuses them
(`BpmnCrossingEditRules.cost.spec.ts` measures the first,
[#3301](https://github.com/Miragon/bpmn-modeler/issues/3301) adds the second). An element cut and
pasted while the document changed it is there twice: the delete is dropped with the notice, the
paste, an element with another id, is kept.

## Costs

- A merge the element merge refuses reads three trees: about 8 ms at 500 nodes and 35 ms at 2000;
  masking the sections adds about 4 ms at 2000 nodes, and a text that holds one keeps its masked
  lines too.
  A merge only it writes costs about a clean merge with the gate
  (`BpmnCrossingEditRules.cost.spec.ts`).
- The gate leaves a part both sides changed otherwise, an element's node or one of its DI nodes,
  to the other rules (`elementsMisplacedByMerge`; those check only documentation, routes and parse
  warnings), so the merge's own rules alone guard what it writes into it: one value per property
  and the label rule. A part both changed alike, or one deleted and the other changed, the gate
  judges as for the line merge.
- Labels outside the default place still clash, and so do two re-measures of one label (a
  documentation against a move that wrapped the name). Of the pairs of two edits of one event,
  gateway or flow, the merge writes 18 of 22, 25 of 42 and 18 of 22 without a lost property on
  #3037's three pair models, against 8, 7 and 8 with the line merge alone. 6 of each lie off the
  play: a flow label against a bend point, on the line merge's path and alike on main. Counted
  strictly, as the label rule reads "kept", that is 12, 19 and 12 against 2, 1 and 2: below
  #3037's 90 % line, mostly a label moved by hand against a move of its owner, and a gateway's
  label above it. Each is refused with the
  notice, none lost silently. The owner accepted this on 2026-12-18 as a clear gain over the line
  merge; merging such labels where bpmn-js agrees is
  [#3188](https://github.com/Miragon/bpmn-modeler/issues/3188), and weighing each scenario by how
  likely it is (a peer's visible cursor makes a hand-moved label against a peer's move rare) is
  [#3187](https://github.com/Miragon/bpmn-modeler/issues/3187).
- bpmn-js drops comments and writes a CDATA text escaped, so a page's first edit of a document
  that holds sections changes each node holding one; a peer's crossing change of such a node is
  refused, as the whole document was before. The other nodes merge, and a node only the page
  changed is written without its comments, as any save of the page writes it and as the line
  merge wrote it before.
- A start tag both changed is refused where one side also changed or added the line below it: the
  line diff joins both lines into one hunk, which the tag merge does not take apart
  ([#3251](https://github.com/Miragon/bpmn-modeler/issues/3251)).
- Delete × modify of linked elements, such as a flow whose end the other side deleted, is left to
  the line merge and the gate.
- The notice says "the same lines" where the element merge refused the same property or a delete;
  a notice of its own belongs to [Lost-edit notices](lost-edit-notices.md).
- A label size is one side's measure; a peer on another platform may measure 1 px otherwise.
- Undo still ends at a peer's change ([BPMN editor undo](bpmn-editor-undo.md)).

## Reopening

Reopen for "front" with lines of its own, for labels outside the default place with oracle evidence
per case or through bpmn-js behind a layout port, or if designIQ moves BPMN onto a shared element
map (D4 in #3037), which would merge different properties for every client of a room at the cost
of a silent last-writer-wins on the same property.

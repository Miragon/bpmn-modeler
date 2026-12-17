# Merging crossing edits per element

- Status: accepted
- Last reviewed: 2026-12-17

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
the same-lines one.

- **Nodes by id.** Each text is read as a tree of nodes keyed by `id` (`elementNodeTree`), one
  element or DI node per line as our modeler writes a model. A node one side changed is taken from
  that side; a node our side added goes where the line merge places it in its parent; the peer's
  order and quoting stand. A node both changed is merged by line inside it, then each run both
  replaced line for line tag by tag (`mergeTagLine`): an attribute one side changed is that side's,
  one our side added goes last, one it removed is dropped.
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
  merge cannot replay: refused. So are a resized owner, two renames and two different re-measures.
- **Refused**, as `sameLines`: an element one side deleted and the other changed, its subtree
  included; the same property changed differently; a changed id (`renamedBpmnIds`); a text with an
  id twice, a comment or CDATA, or tags that do not balance.

## Enforcement

- `elementKeyedMerge.spec.ts`, `elementNodes.spec.ts`, `tagAttributeMerge.spec.ts` and
  `labelBoundsMerge.spec.ts`, the label cases with the bounds one bpmn-js wrote in #3037's fuzz,
  among them the two it placed above an event, which are refused.
- `crossingBpmnEdit.cases.json`, which the core's gate and the emulator's answer.
- The label acceptance check of the crossing simulation
  ([#3182](https://github.com/Miragon/bpmn-modeler/pull/3182)): every merged label against one
  bpmn-js playing both edits, ±1 px, in the pairs and the seeded fuzz and nightly. Its criterion
  for the element merge's path, no label off, takes effect once that check can tell the path apart.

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

## Costs

- A merge the element merge refuses reads three trees: about 8 ms at 500 nodes and 35 ms at 2000. A merge only it writes costs about a clean merge with the gate
  (`BpmnCrossingEditRules.cost.spec.ts`).
- Labels outside the default place still clash, and so do two re-measures of one label (a
  documentation against a move that wrapped the name). Of the pairs of two edits of one event,
  gateway or flow, the merge keeps 18 of 22, 25 of 42 and 18 of 22 on #3037's three pair models,
  below its 90 % line: a label moved by hand against a move of its owner, and a gateway's label
  above it.
- Delete × modify of linked elements, such as a flow whose end the other side deleted, is left to
  the line merge and the gate.
- The notice says "the same lines" where the element merge refused the same property or a delete;
  a notice of its own belongs to [Lost-edit notices](lost-edit-notices.md).
- A label size is one side's measure; a peer on another platform may measure 1 px otherwise.
- Undo still ends at a peer's change ([BPMN editor undo](bpmn-editor-undo.md)).

## Reopening

Reopen for "front" with lines of its own, for labels outside the default place with oracle evidence
per case, or if designIQ moves BPMN onto a shared element map (D4 in #3037), which would merge
different properties for every client of a room at the cost of a silent last-writer-wins on the
same property.

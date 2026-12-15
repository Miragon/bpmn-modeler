# Merging crossing edits per element (parked)

- Status: accepted
- Last reviewed: 2026-12-15

## Context

The line merge of [Crossing edits](crossing-edits.md) keeps two crossing edits only where they
changed different lines. Two edits of different properties of one element often share lines, and
an undo ends at a peer's change ([BPMN editor undo](bpmn-editor-undo.md)). Spike
[#3037](https://github.com/Miragon/bpmn-modeler/issues/3037) asked whether a merge per element and
property keeps both edits, and an undo across a peer's change, without a conflict. The frame was
fixed before it: the host is the authority, no operational transformation of our own, no second
CRDT.

## Decision

Parked on 2026-12-15, not stopped. The line merge with its gate stays the only merge of a crossing
edit, and where both changed the same attribute, documentation, position or route the peer wins and
the user is told. #3037 measured three ways against lines frozen before the first run, and each is
a no-go:

- **An element merge on the host** with `libs/bpmn-merge`'s rules, where the line merge refuses:
  too slow at 500 and 2000 nodes, a reverted peer, and events, gateways and flows kept at 67–73 %.
- **A replay of the page's own edits after the import**: only five edit kinds replay, so different
  properties of a task are kept at 72–75 %.
- **That replay behind the line merge, after a refusal only**: it overrides a peer's label or
  route, told wrongly or not at all (19 regressions on the gateway model), and it needs a host
  verdict per page sync and an "applied through" acknowledgement on all four hosts. None of the
  fixes it needs is sized.

Undo across a peer's change was kept without a reverted peer by the replay, and by an undo as a
revert merge on the host, which was too slow.

## Costs

Two edits of different properties of one element still clash where they touch the same lines, and
the edit is dropped with the notice. In the spike's pairs that is 22–25 % of the task pairs (a
rename against an attribute on the same start tag) and 64–83 % of the event, gateway and flow pairs
(a rename also moves an external label; a move clashes with a move of its label). Undo still ends
at a peer's change.

## Reopening

Reopen when users report such clashes as a real problem, or
[#3067](https://github.com/Miragon/bpmn-modeler/issues/3067) finds reformatting peers common: start
from a sized design of the replay's layout behaviour and of the verdict per sync. Reopen too if
designIQ moves BPMN onto a shared element map (D4 in #3037), which would merge different properties
for every client of a room at the cost of a silent last-writer-wins on the same property, or if
Stage B or designIQ asks to replay a crossing in the modeler instead of `model-sync`'s line merge.
The prototypes stay on the `spike-3037/*` branches; `spike-3037/README.md` on
`spike-3037/way2-composite` holds the plan, the notes, the analysis scripts and how to rerun them.

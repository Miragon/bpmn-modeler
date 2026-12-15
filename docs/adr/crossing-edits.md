# Crossing edits

- Status: accepted
- Last reviewed: 2026-12-15

## Context

Under live sync a peer's change reaches the host while the page's own edit is on its way. The
page sends that edit at the revision it was made on, so the host finds it made against a replaced
revision: a crossing edit. Dropping it loses the user's work although, most of the time, the two
changed different elements. How the page sends edits and imports host texts, and the revision
text history this merge reads, are in [Webview protocol and sync](webview-protocol-and-sync.md#document-sync-and-flush);
the notice for an edit that is still dropped is in
[Telling the user about a lost edit](webview-protocol-and-sync.md#telling-the-user-about-a-lost-edit).

## Decision

Where the core counts the revisions itself (VS Code, the standalone app), a BPMN page sync or
save-flush export made against a replaced revision is merged with the document, not dropped
(`CrossingEditMerge` in `editorSession`, its rules from `BpmnCrossingEditRules`), whether it was
stale on arrival, went stale while it waited in the editor queue, or the host refused its write
because the document changed while it was written. VS Code refuses such a write without saying
why, so the core reads a refusal as stale when its revision moved during the write
(`hostWriteOutcome` in `editorSession`): VS Code fires the change event before it answers the edit.

- **Where.** On the host, in the editor queue: only the host holds the text of every recent
  revision and orders the writes, while the page may not yet have imported the text it would merge
  with.
- **Base.** The last text the revision text history holds for the sync's revision, never
  `latestDocumentSync`. After each merge attempt the attempted text becomes that revision's text,
  merged or not, because the page's next edit there is made on it: that edit is then merged as its
  own change, and neither undoes the merged edit nor brings back a refused one. A forgotten or
  closed revision has no base, and the sync is dropped.
- **Merge.** `mergeCrossingEdit` (`libs/shared`): designIQ's line merge, with a change both sides
  made alike taken once. An edit the document already holds is `alreadyMerged`, writes nothing,
  and a save flush counts it as safe.
- **Placement.** A pure insertion or deletion slides down past the lines it repeats, as git's diff
  does (`slideDown`). The diff trims the common tail first, so without the slide a block appended
  after, or deleted behind, a block with the same closing line was recorded before that line when
  it was the last change of the file: a label or waypoint we added to the older block went into
  the peer's new one, or survived the peer's delete in the older one, and the gate admitted it
  ([#3113](https://github.com/Miragon/bpmn-modeler/issues/3113)). Now a block lands at the end of a
  text as in the middle.
- **Insertions at one point.** Two insertions at one point clash where their first lines are equal
  (`sameStartClash`): two first children of one element, such as two `extensionElements` blocks,
  of which moddle keeps the last, ours, and drops the peer's without a warning
  ([#3114](https://github.com/Miragon/bpmn-modeler/issues/3114)). Where one insertion starts with
  the other, the lines both added go in once: ours adds nothing where the peer's insertion starts
  with it, and only its rest, after the peer's, where it starts with the peer's. Insertions that
  start differently still merge, the peer's first: two elements appended to one process, two
  `outgoing` of one task. The rule slides as `slideDown` does, or two blocks appended after one
  closing line would start alike. Both rules are this repository's, not designIQ's.
- **Gate.** The merged text keeps the engine and parses with the engine's moddle without a warning
  neither side had (warnings counted per text, positions stripped). bpmn-moddle refuses only
  unclosed XML; a duplicate id or a reference to an element the peer deleted is only a warning.
  Before the parse two text rules in `libs/shared` run, which the emulator's gate calls too, and
  refuse rather than repair: a repaired list or route is one neither person wrote.
  `mixedBpmnProperties` refuses as `sameProperty` a merge that holds an element's documentations or
  a flow's waypoints, both sides having changed them, as neither side wrote them: two
  documentations, of which the properties panel shows the first, or a route neither drew
  ([#3147](https://github.com/Miragon/bpmn-modeler/issues/3147)). A list is read under its
  element's base id, which a renamed element's DI node keeps. A route a side changed with a move of
  the flow's source or target is left out: the move rewrote it, so the two edited different
  elements. A data association's ends are its holder and the elements its `sourceRef` and
  `targetRef` children name. `flowsDetachedByMerge` then refuses as `invalidMerge` a merge that
  draws a flow off its shapes although each side drawing it drew its first and last waypoint in
  its source's and target's bounds (2 px tolerance): a move of a task crossing an append to it
  kept the new flow at the task's old place ([#3148](https://github.com/Miragon/bpmn-modeler/issues/3148)).
  A flow a side already drew detached is left alone, so a file that has one still merges. It tests
  the box, not the outline `bpmn-merge` repairs against (3 px, a circle or a diamond): a refusal
  drops the user's edit, so only an end in empty space counts, and an end inside the shape or at an
  event's box corner is admitted. The list rule runs first because a route both changed may also be detached, and
  `sameProperty` names the cause.
- **Write.** At the current revision, through the guarded write. The core re-checks revision and
  content after the gate and after the write (three tries; a merged write refused after another
  change counts as one), then advances the revision, so a page
  edit made on the text before the merged one is merged too, and pushes the merged text itself,
  because its echo guard keeps the change event from doing so.
- **Conflict rule.** Where both changed the same lines, past the line diff's bound, or where the
  gate refuses, the document's change wins: the sync is dropped and the notice names the elements
  the edit changed, by the names they had before it. An element counts only where its own lines
  differ, not where its block only moved: a stock peer writes the DI in canvas order, so a drag
  there followed by a re-import changes that order without an edit.
- **Scope.** IntelliJ owns the revision, so the history's texts are not exact there
  ([IntelliJ bridge](intellij-bridge.md#document-causation-and-session-identity)): it keeps
  dropping, as DMN, Form and the element-template editor do. Orca's documents have no revisions.
  An editor that joins needs merge rules for its `EditorDocumentSync` and a push of the merged text
  in its service's `sync`, as `BpmnModelerService.sync` does. `BpmnCrossingEditRules.cases.spec.ts`
  and the browser specs' emulated host answer one case table (`crossingBpmnEdit.cases.json`), so
  the crossing simulation measures the core's rule. The emulator's gate checks a fixed list of
  references in place of moddle, so a row about another reference holds for the core only.

Rejected: merging in the page, which lacks the host's history and may hold an older text than the
one it would merge with; designIQ's Live Host rule that also refuses an insertion at another
change's edge, which refuses every insertion next to a peer's change, where the slide and the
first-line rule refuse only two insertions at one point that start alike; the element-wise merge
of [Merge](merge.md), which asks the user about conflicts and cannot answer a sync in the editor
queue without a question.

Costs: the page imports twice, first the peer's text, which wipes the edit from the canvas, then
the merged text, which brings it back, so the edit flickers away for one import cycle (median
0.33 s on a small model, 1.25 s at 2000 nodes in the crossing simulation). An edit of the same
element made in that window crosses the core's own merged write: it loses to the user's earlier
edit as a same-lines clash, and the notice reads as a clash with the file. The gate parses once
per merge in the editor queue, three times when the merged text warns: a merge takes 29 ms at
500 nodes and 103 ms at 2000 (50 and 210 ms with a warning, 31 and 126 ms where a route both
changed needs its ends read; `BpmnCrossingEditRules.cost.spec.ts`, 2026-12-15), and later syncs
wait that long. At 2000 nodes the list rule takes 34 ms of that and the flow rule 8 ms, 24 ms where
the merged text draws a flow detached and both sides are read. Both read each text through one tag
reader that stops a tag at the next `<`, so a crafted text costs linear time. A move at one end of a flow crossing a move at
its other end or a bend edit of the flow still merges into a route neither drew while its ends
touch their shapes, as these are edits of different elements. A rename that also gives the DI
node a new id, which no bpmn-js edit does, makes the list that side's alone, so two changes of it
still merge. On a 4-node model with four people about a fifth of the crossings hit the same
element and stay lost (2 % of local edits at a peer write every 3 s). A line merge can join two
edits that are each valid but do not fit together (a shape the peer moved and a bend point the
user dragged next to its old place); only the moddle warnings, the two lists and the flows' ends
are checked, and moddle does not warn for a child BPMN allows once. So two insertions at one point that start differently still merge where the element
takes only one of them: a message and a timer definition added to one start event give a start
event with two definitions, and the gate admits it (a row of `crossingBpmnEdit.cases.json` pins
it). Only a merge per element and property would read both as one property of the start event,
and that merge is parked ([below](#merging-per-element-and-property-parked)). The first-line rule
also refuses two children that start alike where the element allows both; the user's edit is then
dropped with the notice. The slide places an insertion that does start with a line
it repeats after that line: the text is the same, but a change of the other side at that place
then lands on the other side of it.

### Merging per element and property (parked)

Parked on 2026-12-15, not stopped: the line merge with its gate stays the only merge of a crossing
edit, and where both changed the same property the peer wins and the user is told. Spike
[#3037](https://github.com/Miragon/bpmn-modeler/issues/3037) measured three ways against lines
frozen before the first run, and each is a no-go:

- **An element merge on the host** with `libs/bpmn-merge`'s rules, where the line merge refuses:
  2.4–3.7 s p95 at 2000 nodes in one block, a reverted peer, events and gateways kept at
  67–73 %.
- **A replay of the page's own edits after the import**: only five edit kinds replay, so different
  properties of a task are kept at 72–75 %.
- **That replay behind the line merge, after a refusal only**: it re-lays a peer's label or route
  without a notice (19 regressions on the gateway model), and it needs a host verdict per page sync
  and an "applied through" acknowledgement on all four hosts. None of the fixes it needs is sized.

Costs: two edits of different properties of one element still clash where they touch the same
lines, and the edit is dropped with the notice. In the spike's pairs that is 22–25 % of the task
pairs (a rename against an attribute on the same start tag) and 64–83 % of the event, gateway and
flow pairs (a rename also moves an external label; a move clashes with a move of its label). Undo
still ends at a peer's change ([BPMN editor undo](bpmn-editor-undo.md)).

Reopen when a sized design exists for the replay's layout behaviour and for the verdict per sync,
or when designIQ moves BPMN onto its element map, which would merge different properties for every
client of a room (D4 in #3037), or when Stage B asks `model-sync` to hand a crossing to the
modeler. The prototypes stay on the `spike-3037/*` branches; `spike-3037/way2-composite` holds the
plan, the notes, the analysis scripts and how to rerun them (`spike-3037/README.md`).

### What an edit writes

A line merge keeps two edits only where they changed different lines, so an edit writes only the
lines it asked for. On every editing surface the kernel replaces bpmn-js's `bpmnUpdater` and
`bpmnDiOrdering` and adds `minimalWrites` (`kernel/service/minimalWrites.ts`, its rules in
`kernel/domain/minimalWrites.ts` and `kernel/domain/diOrder.ts`):

- A rename, its undo and its redo write no bare `bpmndi:BPMNLabel`, which bpmn-js adds to an
  internal label for a colour the stack never sets; an undo gives back the label the DI had.
- A move inside a pool keeps the element's place in its process, and a lane its place in its lane
  set; `lane.updateRefs` leaves the lanes a flow node stays in alone, so its `flowNodeRef` keeps
  its place on undo and redo too.
- An export keeps the DI order the file had. bpmn-js rewrites every plane into canvas order on
  save, and its canvas follows its import order (the semantic walk, flows and lanes later, each
  lane inserted first), not the file's; so a drag moved the shape's DI block to the end of its
  level, a reopen moved it back, and the first save of another tool's file reordered it. Each DI
  keeps its place from import; a new one goes right after its canvas predecessor, a type change's
  new one takes the place of the DI its type changes started from, and one that now lies in a
  container or on a host whose DI comes later goes right after it, unless the file already had it
  there. That repair is worked out on each export and never kept, so an undo gives the file's
  order back.

Without it a first rename and a move of one task change the same `BPMNShape` block, and a move
inside a pool rewrites its process's and lane's lists. Rejected: cleaning the text at export, which
would also strip labels a file had and leaves the undo stack as it was; restoring the indexes after
each command, which fights every write instead of preventing it. Costs: every editing surface of
`@miragon/bpmn-modeler` writes other XML than stock bpmn-js for the same edit; a peer on stock
bpmn-js still re-appends until the fixes land upstream, where they are to be offered; a bpmn-js
bump that moves the overridden members falls back to stock writes until the pin follows
([private upstream APIs](dependencies.md#private-upstream-apis)). Edits outside one parent keep
stock writes: an undone delete goes to the end of its process, and a moved text annotation to the
collaboration.

With the file's DI order a drag inside one parent writes only its bounds and waypoints, and opening
and saving a file changes no DI line. On the restaurant fixture (272 pairs, 2026-12-14) a drag
crossing a stock peer's move clashed in `git merge-file` in 32 pairs instead of 166, and on a file a
stock tool saved after a drag in 45 instead of 272 (the line merge: 25 instead of 272); the first
save reorders none of the 114 harvest files instead of all; an export of 5000 tasks and their flows
takes 102 ms against stock's 98.
Draw-order interop is not a goal. bpmn-js writes canvas order because Trisotech draws in DI order
([bpmn-js#985](https://github.com/bpmn-io/bpmn-js/issues/985),
[camunda-modeler#1326](https://github.com/camunda/camunda-modeler/issues/1326)); the repair keeps
that case for a session's edits, since it moves a block only where a shape moved into a container
or onto a host whose DI comes later; a file that already had a child before its container keeps
that order.
Rejected: sorting by bpmn-js's import order on export, which still reorders every file another tool
saved after a drag. Costs: the file no longer records the z-order a drag gave in the session, so a
tool that draws in DI order may draw a dragged shape under an overlapping sibling; a drag into a
container or onto a host still moves the shape's block; a stock peer still reorders on its own
saves; a bpmn-js bump that renames `bpmnDiOrdering` brings the stock order back until the pin
follows. The kept order and the file's containers are taken on `import.done`, so a canvas patch
that skips the import (#2989) must hand them over from the patched text, through a method
`FileDiOrdering` does not have yet; otherwise the patch's export differs from that text and every
patch falls back to the full import.

## Measuring it against designIQ

A local command, `soak:real-chain` in `apps/vscode-plugin/test/soak/`, runs our extension,
designIQ's extension and Live Host and a scripted peer in one real VS Code, and counts lost and
reverted edits, wedges, blank canvases, stuck overlays, "File Modified Since" and dirty tabs per
scenario. The emulated host of the browser specs measures our rule; only the real chain shows what
designIQ's side does with it (a refused pull, a save over a newer file), and that side changes
outside this repository.

- **designIQ's code is an input.** A checkout plus a ref with pull requests merged locally, so a
  fix can be measured before designIQ merges it, and two states side by side. The soak never
  writes to designIQ's remote.
- **Local, not CI.** It needs designIQ's sources and a Node of designIQ's choice, and a run of the
  race band takes many minutes; a CI job would hold a copy of designIQ's build steps.
- **Every count is checked before it is trusted.** Each run first causes one refused edit, one
  notice and one "File Modified Since" and prints a detector that misses its own as blind. A count
  the run could not take is printed as "not measured", never as 0: a try that failed in the
  harness or a follow-up drag that could not be made keeps a criterion from reading "met". The race
  band counts only tries in which designIQ refused a pull, and criterion 4 needs 100 of them.
- **Only the edit as made counts as kept.** A drop that lands a part of the delta, further, the other
  way or off its axis, and a typed panel value that never reaches the room count as lost edits: the
  room then holds something other than what the user did, and "kept" would hide a broken carry.
- **The page times the peer's change.** Our webview stamps the mutation that draws the peer's
  change and the next frame after it; the offset to the runner's clock is measured by round trips
  before each try, since the renderer's and Node's epoch clocks can drift apart over a long run.
  Polling the canvas from the runner would add its own round trips to every sample.
- **The same element is played in both orders, and a loss is forced.** Both sides rename one
  task, a single line neither side can merge, where the peer must win and the user be told.
  Crossings of one line are too rare to time a notice 100 times, so peer first is forced through
  the page's import throttle. Ours first holds the peer's own connection, a peer with latency: a
  delayed write would see our rename and not cross it.
- **The large model is generated, as our editor writes it.** `--fixture large-500` runs on the
  500-node model of `scripts/perf/`, passed once through bpmn-moddle with the Camunda descriptor,
  which is what bpmn-js's `saveXML` runs. The generator's raw text orders Camunda attributes
  otherwise, so our first edit would rewrite nearly every task line and every crossing would read
  as a loss.

Costs: the soak builds our repository in the container on every run (about 1.5 minutes) and
designIQ per state. It reads designIQ's log texts, setting keys and build scripts, and VS Code's
log lines for a refused edit and a save error, so a change on either side breaks it until the
soak follows; the detector check makes that loud rather than silent. A refusal by VS Code carries
no extension id: designIQ's refusals are VS Code's refusals minus the ones our log names. Our log
names each of our refused writes: with a warning when the edit is dropped, with an info line when
it is merged. Specs build both lines with the core's own functions, so a rewording fails there.
The large fixture assumes moddle's output equals our webview's export; if a moddle extension of
the webview changes that, crossings on it read as losses until the fixture follows. It adds
`camunda-bpmn-moddle` (the core's version) to the extension's dev dependencies. The shown time
starts at the peer client's write, so it includes designIQ's line diff of the whole text. The
peer-first aim depends on the page's 300 ms import throttle: a change of the throttle turns it
into a miss, which the summary prints as such, never as a pass. The peer's relay is one more port
in the container. A notice's delay rests on two more clocks, the extension host's and the
workbench's, each off by about 1 ms, and on the recorder extension answering a clock request.


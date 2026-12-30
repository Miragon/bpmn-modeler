# Crossing edits

- Status: accepted
- Last reviewed: 2026-12-30

## Context

Under live sync a peer's change reaches the host while the page's own edit is on its way. The
page sends that edit at the revision it was made on, so the host finds it made against a replaced
revision: a crossing edit. Dropping it loses the user's work although, most of the time, the two
changed different elements. How the page sends edits and imports host texts is in
[Webview protocol and sync](webview-protocol-and-sync.md#document-sync-and-flush); the notice for
an edit that is still dropped is in [Telling the user about a lost edit](lost-edit-notices.md);
how the rule is measured against designIQ is in [Crossing edits against designIQ](crossing-edit-soak.md).

## Decision

Where the core counts the revisions itself (VS Code, the standalone app), a BPMN page sync or
save-flush export made against a replaced revision is merged with the document, not dropped
(`CrossingEditMerge` in `editorSession`, its rules from `BpmnCrossingEditRules`), whether it was
stale on arrival, went stale while it waited in the editor queue, or the host refused its write
because the document changed while it was written. VS Code refuses such a write without saying
why, so the core reads a refusal as stale when its revision moved during the write
(`hostWriteOutcome` in `editorSession`): VS Code fires the change event before it answers the edit.

- **Where.** On the host, in the editor queue: only the host holds the current text and orders the
  writes, while the page may not yet have imported the text it would merge with.
- **Base.** The text the page made the edit on ([Base of a page edit](#base-of-a-page-edit)), never
  `latestDocumentSync`. After each sync or save flush the core wrote, merged or dropped, its text is
  the base of the page's next edit at that revision, because the page's next export is made from
  the same canvas: that edit is then merged as its own change, and neither undoes the merged edit
  nor brings back a dropped one. An edit with no known base is dropped.
- **Merge.** `mergeCrossingEdit` (`libs/shared`): designIQ's line merge, with a change both sides
  made alike taken once; where both changed the same lines, the merge per element and property
  ([Merging crossing edits per element](element-level-merge.md)). An edit the document already
  holds is `alreadyMerged`, writes nothing, and a save flush counts it as safe. A deletion both made
  alike clashes where another change puts back a line with an id it deleted, or a section's text
  (`putBackClash`): a move reads as both, so a move crossing a delete kept the element, and the
  delete was lost without a notice; a comment both moved was written twice.
- **A text over lines is one value.** A script, a condition, a parameter's value or a timer that
  runs over lines clashes where each side made a change inside it the other's changes do not hold,
  though on different lines (`oneValueTexts` with the element merge's `textRanges`, the rule
  `changedApartIn`); where one side's changes hold the other's, that side's text is written, checked
  in both directions. The line merge wrote both changes, a text neither wrote and that can run
  ([#3193](https://github.com/Miragon/bpmn-modeler/issues/3193)). The rule sits in the merge, not
  the gate: the gate reads properties by element id, which a parameter or script lacks, while the
  merge's own hunks say which side changed which line. Only the crossing merge passes it; designIQ's
  merge and the gate's reading keep writing both.
- **Alignment.** Each side's diff first pairs the lines that carry an id as markup and stand once in
  both texts, the longest run both keep in order (patience diff's rule), and runs Myers only between
  them (`lineAnchors`, the `anchored` alignment): a change of one of two pasted copies then stays in
  it where the other side moved the other, which Myers put into the moved copy for the element rule
  to refuse. On the twin fuzz of [#3037](https://github.com/Miragon/bpmn-modeler/issues/3037) (3,000
  cases, without and with DI) the host keeps 2,151 and 2,229 crossings instead of 1,407 and 1,638.
  Only the crossing merge asks for it: designIQ's merges and the gate's reading keep Myers
  (anchored, the gate changed no verdict and cost 6-8 ms more).
- **Placement.** A pure insertion or deletion slides down past the lines it repeats, as git's diff
  does (`slideDown`): the diff trims the common tail first, so a block appended after, or deleted
  behind, a block with the same closing line was recorded before that line, and a label or waypoint
  we added to the older block went into the peer's new one or survived its delete
  ([#3113](https://github.com/Miragon/bpmn-modeler/issues/3113)).
- **Insertions at one point.** Two insertions at one point clash where their first lines are equal
  (`sameStartClash`): two first children of one element, such as two `extensionElements` blocks, of
  which moddle keeps the last and drops the peer's without a warning
  ([#3114](https://github.com/Miragon/bpmn-modeler/issues/3114)). Where one insertion starts with
  the other, the lines both added go in once. Insertions that start differently still merge, the
  peer's first: two elements appended to one process, two `outgoing` of one task. The rule slides as
  `slideDown` does. Both rules are this repository's, not designIQ's.
- **Gate.** The merged text keeps the engine and parses with the engine's moddle without a warning
  neither side had (warnings counted per text, positions stripped). bpmn-moddle refuses only
  unclosed XML; a duplicate id or a reference to an element the peer deleted is only a warning.
  Before the parse two text rules in `libs/shared` run, which the emulator's gate calls too, and
  refuse rather than repair: a repaired list or route is one neither person wrote (a route bpmn-js
  lays after both edits is no repair: [Routes and labels in a crossing
  edit](crossing-edit-geometry.md)). `mixedBpmnProperties` refuses as `sameProperty` a merge that
  holds an element's documentations or a flow's waypoints, both sides having changed them, as
  neither side wrote them: two documentations, of which the properties panel shows the first, or a
  route neither drew ([#3147](https://github.com/Miragon/bpmn-modeler/issues/3147)). A list is read
  under its element's base id, which a renamed element's DI node keeps. A route the merge derived
  (`routesDerived`) or named in `routesNotDerived` is left out: the merge decided it, and the gate
  refuses the latter as `invalidMerge` after the flow rule. Any other route both changed is held to
  one side, a moved end or not, so one the merge does not plan (a renamed flow) is refused.
  `flowsDetachedByMerge` then refuses as `invalidMerge` a merge that draws a flow off its shapes
  although each side drawing it drew its first and last waypoint in its source's and target's bounds
  (2 px tolerance): a move of a task crossing an append to it kept the new flow at the task's old
  place ([#3148](https://github.com/Miragon/bpmn-modeler/issues/3148)). A flow a side already drew
  detached is left alone, and only an end in empty space counts (the box, 2 px), as a refusal drops
  the user's edit. The list rule runs first because a route both changed may also be detached, and
  `sameProperty` names the cause. Last, once the merged text parses, `elementsMisplacedByMerge`
  refuses as `invalidMerge` a merge that holds an element only one side changed otherwise than that
  side made it, or one neither changed otherwise than the document has it (each read by its base id,
  which a shape, an edge or a plane keeps; an element the base lacks counts only where a DI node of
  its own draws it, since without one it may be renamed). A line diff aligns lines, not elements, so
  a side's change could land in a twin of the element it was made in, which every earlier rule
  admitted; the anchored alignment keeps most of these in place, but not a twin whose first line a
  side changed. Each element is compared whole because a check of only the elements the merge
  changed missed a twin the edit also touched, a swap and an element the edit added: on 150,000
  random pairs on three or four twins it admitted 456 misplaced merges, this rule none, and neither
  refused a correct one. Its node and each DI node are judged apart, a part both changed alike as
  both made it and a part one side deleted and the other changed as gone; only a part both changed
  otherwise is left to the earlier rules. Judged whole, a node change crossing a shape move went
  unchecked, and a change both made alike could go in twice.
- **Write.** At the current revision, through the guarded write. The core re-checks revision and
  content after the gate and after the write (three tries; a merged write refused after another
  change counts as one), then advances the revision, so a page
  edit made on the text before the merged one is merged too, and pushes the merged text itself,
  because its echo guard keeps the change event from doing so.
- **Conflict rule.** Where both changed the same lines and the element merge refuses too, past the
  line diff's bound, or where the gate refuses, the document's change wins. Where the clash lies
  in the edit, only the part that clashes is dropped and the rest is merged ([Dropping only the
  part that clashes](element-level-merge.md#dropping-only-the-part-that-clashes)); else the sync is
  dropped. The notice names the elements the dropped part changed, by the names they had before it. An element
  counts only where its own lines differ, not where its block only moved: a stock peer writes the
  DI in canvas order, so a drag there followed by a re-import changes that order without an edit.
  A change inside a child no shape or edge draws, such as an event definition or a form field,
  names the element drawn around it, the one the user edited; the process a plane draws does not
  count, so its undrawn children keep their own ids.
- **Over the page's own edits.** A page that imported a peer's text before the core merged its
  edit into it makes its next edit there, without its own, and the two clash, as each keystroke of
  a script tab does. Where the merge refuses an edit made at the revision and on the text a run of
  the page's merged writes (nothing between them) started from, an own change it clashes with goes
  into its base only where the edit holds all of it (`baseUnderOwnEdits`): each of its lines
  replaced one for one, either as the own change wrote it or with every attribute the own change
  changed changed too and, in every text between tags it changed, a replaced span that takes in
  the own change's and removes none of the characters it wrote (`changedTagParts`); where the own
  change added or removed lines, the edit replaced the same lines, held by the same test. The edit
  merges on that base into the run's text, then into the changes since with the rule above, and
  wins only over what it holds. Any other clash refuses with a notice. This rule is the only guard
  against a dropped own change: a dropped value is the edit's own base value, which the gate takes
  for one side's; the gate judges what each step holds, and a refusal names the first merge's.
  Why: the clash is with the page's own edit, which it lost from view
  ([#3099](https://github.com/Miragon/bpmn-modeler/issues/3099)). Rejected: absorbing every
  clashing own change, which silently dropped what the edit lacked; an element merge where the
  edit wins per property, a resolver through every level of `elementKeyedMerge`. Costs: an edit
  that renamed a start tag whose other attribute the own change set, typed into a condition whose
  language it changed, or changed a text elsewhere than the own keystroke, still refuses.
- **Scope.** IntelliJ owns the revision, so the core's revisions are not exact there
  ([IntelliJ bridge](intellij-bridge.md#document-causation-and-session-identity)): it keeps
  dropping, as DMN, Form and the element-template editor do. Orca's documents have no revisions.
  An editor that joins needs merge rules for its `EditorDocumentSync` and, in its service's `sync`,
  a push of the merged text and an answer to a crossing it did not merge, as
  `BpmnModelerService.sync` does ([Document sync](webview-protocol-and-sync.md#document-sync-and-flush)). `BpmnCrossingEditRules.cases.spec.ts`
  and the browser specs' emulated host answer one case table (`crossingBpmnEdit.cases.json`), so
  the crossing simulation measures the core's rule. The emulator's gate checks a fixed list of
  references in place of moddle, so a row about another reference holds for the core only.

Rejected: merging in the page, which may hold an older text than the one it would merge with; designIQ's Live Host rule that also refuses an insertion at another
change's edge, which refuses every insertion next to a peer's change, where the slide and the
first-line rule refuse only two insertions at one point that start alike; the element-wise merge
of [Merge](merge.md), which asks the user about conflicts and cannot answer a sync in the editor
queue without a question.

Costs: the page holds the peer's text back until the merge replaces it ([Webview protocol and
sync](webview-protocol-and-sync.md)), so that change shows later. Past the hold's limit the
edit is off the canvas until the merged text imports. An edit of the same element made before the
page imports the merge crosses the core's own merged write: it loses to the user's earlier edit as
a same-lines clash, and the notice reads as a clash with the file. The gate parses once per merge
in the editor queue, the document too where the merged text warns, and the page's text only where
the document does not cover those warnings: a merge takes 29 ms at 500 nodes and 103 ms at 2000
(`BpmnCrossingEditRules.cost.spec.ts`, 2026-12-15), 35 to 50 % more with a warning the
document has, and later syncs wait that long; each merge logs its own time, for [the soak and
real sessions](crossing-edit-soak.md). Of the 103 ms at 2000 nodes the list rule takes
34 ms, the flow rule 8 (24 where a flow is drawn detached) and the element rule, three line diffs, 24; the two text rules read
through one tag reader that stops a tag at the next `<`, so a crafted text costs linear time; a
merge that derives a route costs more ([Routes](crossing-edit-geometry.md#costs)). A rename that
also gives the DI node a new id, which no bpmn-js edit does, makes the list that side's alone, so two changes of it
still merge. On a 4-node model with four people about a fifth of the crossings hit the same
element and stay lost (2 % of local edits at a peer write every 3 s). A line merge can join two
edits that are each valid but do not fit together; only the moddle warnings, the two lists, the flows' ends
and which elements changed are checked, and moddle does not warn for a child BPMN allows once. So two insertions at one point that start differently still merge where the element
takes only one of them: a message and a timer definition added to one start event give a start
event with two definitions, and the gate admits it (a row of `crossingBpmnEdit.cases.json` pins
it); the element merge, where it runs, refuses both children ([Merging crossing edits per
element](element-level-merge.md)). A text over lines counts as changed where a side changed the
line that opens or closes it, so a change of the tag on that line against a change of the value is
refused, though the line merge alone merged it right: a parameter's `name`, a condition's
`language`, a `camunda:script`'s `scriptFormat`, a timer's `xsi:type`
([#3200](https://github.com/Miragon/bpmn-modeler/issues/3200)). A documentation over lines both
changed is refused as `sameLines` before the gate's `sameProperty`. Each text is found in the
base's lines as read ([Reading a text for a crossing merge](crossing-edit-reading.md)), so a line
like a tag inside a CDATA section or a comment is text. Reading those texts adds a pass over the base to each clean line merge, under
1 ms at 2000 nodes, as a line followed by a start tag is skipped unread. The first-line rule also
refuses two children that start alike where the element allows both; the user's edit is then
dropped with the notice. The slide places an insertion that does start with a line
it repeats after that line: the text is the same, but a change of the other side at that place
then lands on the other side of it, which the element rule refuses where that is another element.
That rule refuses the twin cases the anchors leave (91 and 61 of the 3,000), dropping the user's
edit with the notice though the two edits changed different elements. The anchors add about 4 ms
to the line merge at 2000 nodes (7 to 11 ms, under 1 ms at 500), below the noise of the whole
merge, and refuse a few crossings Myers merged (25 and 17), mostly as `sameLines`; a property both
added alike beside the edit's delete of the next element, which Myers merged once, is refused.

### Base of a page edit

The BPMN page sends the text it imported (`baseContent` on `SyncDocumentCommand` and
`DocumentFlushedCommand`) with its exports after an import until a sync carried it: the first sync,
and every save flush before it. The core keeps one slot per editor session (`PageSyncBase` in
`editorSession`): the revision and content of the page edit it processed last, sync or save flush,
written, merged or dropped, and the import that edit was made on. An edit at the slot's revision
that names no import, or the slot's import, is made on the slot's content; any other edit on the
text it names. A write the host refused, or that threw, leaves the slot on the text that edit was
made on.

- **Why the page says it.** The core kept the texts of the last 16 revisions and guessed which one
  a page had imported, first from what it had sent, then from a message the page sent after each
  import. Each guess had a bound a busy or hidden page outran: a page that
  imported a text after 16 more were sent, or folded them while it was busy, or one near the 8 Mi
  character limit, synced at a revision whose text was gone, and its edit was dropped
  ([#3117](https://github.com/Miragon/bpmn-modeler/issues/3117)). Only the page knows the text it
  edited, so no count of sends or reports bounds it.
- **When it is sent.** Until a sync carried it: a sync whose export started before a newer import
  carries the base that export was made on, and the newer import's base waits for the next sync. An
  import that fails leaves the base for the next sync. A sync that carries none (after an import
  without content, or on a page that never sends one) is merged only on the slot.
- **Why a flush moves the slot.** A flush exports the canvas the page's next sync is exported from,
  so that sync is made on the flushed text, whether the core wrote, merged or dropped it. Merged on
  the text before the flush, a peer that read the saved file and changed what the flush changed
  clashed with the flush's own change, and the page's next edit was dropped.
- **Why a refused write leaves it.** The document never took that edit, and the page, which keeps
  showing it, writes it again with its next export: at the same revision that export replaces the
  whole text, edit included. Merged on the refused text after a peer's change, the edit was taken
  for the peer reverting it: an edit of another element was written without it, and a retry of the
  same element clashed with the peer's change and was dropped as well.
- **Why the import is compared.** The page cannot tell whether the core wrote its flush: the reply
  can come after the core stopped waiting, or answer the standalone app's own flush. So the page
  names its import again with its next sync, and the core tells an edit made after a flush it
  processed from one made on a newer import by the text named. At one revision a page imports the
  text the document holds, the last edit the core wrote there, so it finds the same import again
  only where the host refused or failed each write of an edit made on it, and the slot's content
  is then that import.
- **Order.** The core takes a page's edits in the order the page posted them, and the page posts a
  flush's export only once a sync whose export started before it was posted (`exportContent` on
  `WebviewDocumentSync`), so each export is merged on the one made before it. A sync posted after
  a flush it was exported before would lack the input the flush applied, and merged on the flushed
  text it would take that input out of the document until the page's next sync put it back.
- **Hosts.** Only the BPMN page sends it (`sendsEditBase` on `WebviewDocumentSync`), because only
  BPMN edits are merged; only the core that counts the revisions keeps the slot and reads it.
  IntelliJ's bridge passes the field through to the core, which drops a crossing edit there; the
  Theia contribution and Orca ignore it.

Rejected: the revision text history (bounds a page outruns, as above, and up to twice 8 Mi
characters per editor); flow control, one unreported send per page, which stalls a page that
misses a report; the page forgetting its import once a flush carried it, which leaves the next
sync without a base where the core never wrote the flush. Costs: the first sync after each import (on open, on reload, after an outside
change or a merge the core renders) carries the whole imported text, and so does every save flush
before that sync, so such an edit sends the text at least twice, on IntelliJ through JCEF and the
bridge for nothing; the core keeps two more texts per editor session, the last edit and its import,
and compares a named import with the slot's once per such edit; a save's flush waits for a sync
export in progress; an edit whose write the host refuses is merged again with each later sync at
that revision, and each such sync the host refuses brings its own notice.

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
- An undo gives back the text before the command, a redo the text after it. bpmn-js reverts a
  removal by appending: an undone delete, type change or reconnect sent flows to the end of
  `flowElements` and `outgoing`, and an exclusive gateway whose conditions overlap takes the first
  flow that matches, so the undo could change what the process does. `UndonePlaces` reads, before
  each command, the container and the place of its element in every list the command can take it
  out of (process, artifacts, data, lanes, incoming and outgoing, categories, roots, diagrams) and
  gives both back after the revert, which hands a data object that two references share to the
  container of the one it reverts. What the command left alone stays where the undo finds it. A
  place is the neighbours first, the index last and clamped, so it holds when a peer's patch added
  or removed members in between. `UndoneReferences` keeps what the revert or redo itself loses: a
  default flow, a data association's target property, the plane of a data store beside the pools
  or of a collapsed sub-process whose type changed, the category of a group named for the first
  time. What was absent is absent again: a name, an `isExpanded`, a label and its bounds
  (`MinimalWrites`, `LabelOrigins`).

Without it a first rename and a move of one task change the same `BPMNShape` block, and a move
inside a pool rewrites its process's and lane's lists. Rejected: cleaning the text at export, which
would also strip labels a file had and leaves the undo stack as it was; restoring the indexes after
each command, which fights every write instead of preventing it. `UndonePlaces` restores after a
revert only, which is narrower: an edit is meant to change the lists, so its writes are told apart
only one by one, while an undo has one right result, the lists from before its command. Costs:
every editing surface of `@miragon/bpmn-modeler` writes other XML than stock bpmn-js for the same
edit; a peer on stock bpmn-js still re-appends until the fixes land upstream, where they are to be
offered; a bpmn-js bump that moves the overridden members falls back to stock writes until the pin
follows ([private upstream APIs](dependencies.md#private-upstream-apis)). Edits outside one parent
keep stock writes: a text annotation moved out of its pool goes to the end of the collaboration.
The commands' lists are written down once (`listMembershipInternals`), so a list a bpmn-js bump
adds is appended to again until the seeded round trips of `undoText.browser.spec.ts` name it. An
undo still leaves the empty lane set bpmn-js makes for a pool's first lanes or a lane's split.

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

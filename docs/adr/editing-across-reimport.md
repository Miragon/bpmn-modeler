# Editing across a re-import

- Status: accepted
- Last reviewed: 2026-12-19

## Context

An outside change (a text editor, Git, an agent or a peer in a collaborative session) re-imports
the diagram on the same modeler instance. bpmn-js replaces every element on an import, so input
the user has in flight (panel input in its debounce, a running drag, an open label editor or
search pad) would otherwise land on removed elements, break the import or wedge the command stack. The surfaces,
modes and session around it are in [BPMN modeler](bpmn-modeler.md); the host's document sync is in
[Webview protocol and sync](webview-protocol-and-sync.md); private upstream members are gated as in
[Dependencies](dependencies.md#private-upstream-apis).

## Decision

### Re-import

A re-import on the same instance, after a text editor, Git or an agent changed the
file, goes through `reloadDiagram(xml)`, which all three handles declare. `SurfaceView.keepAcross`
is the one home of the rule: it captures plane, viewbox and selection, loads, and applies them
again, also when the import throws after it cleared the canvas. A failure before the clear leaves
the view alone: moving it would complete an open label editor into the old diagram. Before the first load it keeps
nothing, so the initial fit runs. A viewbox is plane-relative, so it goes back only onto the plane
it was taken on (`restoresViewboxOn`, shared with the search pad's Escape). Without that plane the
view fits the one shown, since diagram-js keeps the gone plane's viewbox across the clear. The IDE webview and the Orca plugin call it instead of capturing
the view themselves.

### The import guard

bpmn-js clears the canvas before its structural checks throw ("no diagram to display", "no process
or collaboration"), so a text with nothing to draw blanked the diagram, emptied the undo history and
left an implicit root no export accepts. Every kernel import (`loadDiagram`, `reloadDiagram`,
`newDiagram` with a template) therefore runs `importDiagram` (`diagramXml.ts`), which first asks the
import guard: it parses the text with the instance's own `moddle` and runs bpmn-js's
`importBpmnDiagram` on a stand-in diagram that draws nothing. A rejected text throws
`unreadableText` before anything reaches bpmn-js: no import event, no clear, no viewbox move; the
diagram, selection, undo history and an open label editor stay. The message names the stage and the
first ten warnings by their message. An accepted text is imported from the guard's parse: for one
synchronous call `moddle.fromXML` answers `importXML` with it, so there is one parse and every
import event and bpmn-js's error shaping stay; `importDefinitions` with the parsed definitions would
lose `import.parse.*`. A text an `import.parse.start` listener rewrote is parsed again and is not
guarded. The walk fills a missing `plane.bpmnElement` and adds each lane to its flow nodes'
`lanes`; both are undone, so the import does them once and still logs its correction. The stand-in
keeps the roots it adds by id, as the canvas does, so a root bpmn-js cannot set (a process with an
empty or no id) or cannot draw (a root whose DI is a shape) is rejected too. Stage B's contract adapter gets the guard through the `DiagramTextGuard` port. Hosts
ask `isReadableBy(surface, text)` from the unpublished editing entry before they believe a text's
engine; it answers `false` for a blank text, which has nothing to draw. Costs: the dry walk adds about 4.5 / 15 / 45 ms at 500 / 2000 / 5000 nodes in Chromium (the
parse, 21 / 47 / 112 ms, only moved); both upstream assumptions are pinned by the upstream-shape
test, and a broken one costs a second parse or an unchecked structure, reported once; agreement
with bpmn-js is shown on fixed texts and on every cut at a tag's end, not proven; a failure the
stand-in cannot see (a throwing import or root listener) still clears the canvas and takes the path of a failed re-import below; `newDiagram` without a template imports
bpmn-js's own constant, unguarded. npm consumers no longer see `import.parse.start`,
`import.parse.complete` or `import.done` with an error for a rejected text, and bpmn-js keeps its
definitions.

### Patching the canvas for a peer's rename or move

A re-import draws every element again (0.7 s at 2000 nodes, 2.1 s at 5000, for one rename) and
moves the user's label editor, drag and panel input to new objects. `reloadDiagram` therefore first
tries a patch (`PeerPatch`, [#2989](https://github.com/Miragon/bpmn-modeler/issues/2989)): it
compares the guard's parse with the live definitions over the diff library's `walkContainment`
(`comparePeerChange`, `kernel/domain/peerChange.ts`), not `computeDiff`, which builds a whole diff
model for one rename. A text that differs only in names, shape bounds, waypoints,
label bounds and the order of containment lists and `flowNodeRef` is written onto the drawn
elements (`CanvasPatch`), not through `modeling`, which would put the peer's change on our undo
stack and sync it back as our edit. The patch then exports and is kept only when the export equals
the moddle's own serialization of the parsed text, byte for byte: both come from our serializer,
which writes LF, so a CR left is one the parse kept inside a value. Anything else takes the full
import with the guard's parse, as before. `loadDiagram`, `newDiagram`, the viewer and a language
refresh (`redrawDiagram`, which needs every label translated again) always import.

- **Our serialization, not the peer's.** A peer that writes its own format patches; a text our
  import changes (bpmn-js adds `isMarkerVisible` to exclusive gateways) imports until a bpmn-js
  writer saved it.
- **A text the parse warns about** (an attribute its type does not define, an unresolved
  reference) patches too and hands the parse's warnings on: the import reads the same parse, and a
  change to what the parse kept fails the export check. Refused, one such text made every later
  reload a full import (153 of 226 in the crossing simulation). Cost: as before, a patch does not
  hand on the import walk's own warnings (a DI without an element).
- **Undo.** A patch keeps the steps that hold nothing the peer changed, by the aspects of the edits
  it applies and the labels it placed anew (`placedLabels`), and drops the rest without
  `commandStack.changed` ([BPMN editor undo](bpmn-editor-undo.md)).
- **Held input.** Each carry participant names the elements its input acts on (`heldElements`).
  A change that touches one of them, or input on an element it cannot name, takes the full import
  with the carry: `elements.changed` would render the panel field anew or move the dragged shape
  under the pointer. An open search pad and a create or paste drag count as unknown, since
  diagram-js closes the pad and cancels a create on any `elements.changed`. Input on other
  elements stays as it is.
- **Events.** A patch fires `elements.changed` and, once kept, `diagram.patched`
  (`DIAGRAM_PATCHED`, exported), but no `diagram.clear` or `import.done`: a faked `import.done`
  would have its listeners read the whole diagram again, the cost the patch saves. A plugin that
  renews state only on `import.done` misses a patch, a change to the plugin contract.
  `FileDiOrdering.rememberFileOrder` takes the file's DI order; the layouter drops an in-flight
  format on `diagram.patched`. The other `import.done` listeners read what a patch cannot change
  or follow `elements.changed` (the PR lists each).
- **As the import draws it.** The export check reads the model, not the canvas, so where the import
  draws from the text the patch repeats its rule (`canvasPatchInternals`, pinned in
  `upstreamShape`) or refuses: it places external labels as the import does (`importedLabel`) and
  puts the text's label DI back after `elements.changed` (`keepingLabelDi`). A reordered list of
  drawn elements, which a move inside lanes produces in bpmn-js, is drawn in the order the import
  would add the elements, recorded by a dry-run walk on the guard's stand-in (`importWalk`), not
  re-implemented; it sorts every parent's children, attachers and connections. It refuses a name or
  a reordered list nothing draws, which no `elements.changed` would announce to the panel or lint;
  a name that would add or drop an external label; a data store whose centre crossed its pool's
  border; and an edge with fewer than two waypoints. The specs compare each patched canvas with a
  fresh import (`canvasSnapshot`), on every root.

Costs: a second way onto the canvas that must agree with the import, held by the export check and
the repeated rules, not proven; a text that then imports pays the check (about 20 % at 2000
nodes); a reorder walks the text a second time (the guard's walk is not kept) and sorts every
element's lists; a refused patch has already changed the canvas, which the import replaces; the
kernel imports the diff library's pure entry.

### Input across a re-import

One kernel seam, `ImportCarry`, takes the user's input out of the
editor before any import clears the diagram: a `diagram.clear` listener at priority 2000, above
Selection's reset and `Canvas._clear`, that asks each participant in a fixed order. `diagram.clear`
covers every entry point (`reloadDiagram`, `loadDiagram`, `newDiagram`, a direct `importXML`) and
is the last synchronous point before the importer draws; a cancel in the page's document sync
would leave the async parse in between and reach neither Orca nor npm embedders. Only
`reloadDiagram` resumes, once, after the view restore, in the same order (panel input, gesture,
search pad, label editor), and tells each resume whether the import failed; what a resume cannot put back is a
`LocalInputLoss`, one warning line from one builder.

Each loss, and each command the kernel stops below, goes to the reporter as a lost-edit report: its
kind, reason, element id and name and the dropped text. The in-repo `onEditLost` sink gets it
instead of `onWarning`, which otherwise gets the same line; the BPMN page sends it to its host,
which shows the notice ([Telling the user about a lost edit](lost-edit-notices.md)).
The carry reads the shown names at every clear, before the participants capture, because
cancelling panel input leaves its value in the element; a loss names its element as it was then,
else as the import drew it. A drag holds a registry id (an external label's is `<id>_label`), so
the names are kept by registry and business object id. The cost is one registry scan per import,
not measured. After a re-import that failed after the clear
no participant puts input back: the diagram is half drawn, so a restarted drag or a reopened editor
would edit elements the next import replaces again; each participant only reports its loss, with
the failed import as the reason (`restoresInputAfter`). `loadDiagram`, `newDiagram` and a direct
`importXML` drop what was captured unsaid: they replace the document, so no edit to a revision of
it was lost. A participant that throws, in capture or resume or in a resume's later put-back, is
reported and does not abort the import; a put-back that throws no longer counts as pending
input. The page's document sync holds back an edit made while a host import runs, a resume's
included, and sends it once the import ended, at the revision imported. Properties-panel input
still waiting in its debounce is the first participant and is dropped before the import, not
applied: it was typed against the revision the import replaces, and applied inside the import it
lands on removed elements, adds an implicit root and breaks the import or every later export. The
panel's text fields also commit on blur outside the debounce, and removing a focused field fires
that blur, so the cancel takes the focus out of a focused panel field with its blur commit held
back, on every import: both `blur` and `focusout`, since preact/compat registers the panel's
`onBlur` as a `focusout` listener. It moves the focus into a hidden holder, not onto the page's
body: there the canvas would take it (the bridged clipboard's focus repair after
`selection.changed`), and a key meant for the field would run a diagram shortcut; Backspace deleted
the selected element. The holder collects the keys typed meanwhile.

After a re-import the focused field's last dropped value goes back into the same field of the
element with the same id, once the panel drew that field again, and waits in the debounce like a
key, so it commits as one normal edit at the imported revision; the focus and caret come back, and
the keys the holder collected are inserted at the caret. A text or FEEL pop-up the input was typed
into reopens with it, since the panel's redraw closes it; a flush meanwhile writes into the field.
A focused field with nothing waiting gets its focus and caret back the same way. The import draws the panel
anew, and a list item (an input mapping, a header, an extension property) keeps its open state in
component state, so it came back collapsed: the restore focused a hidden field, the focus fell to
the page's body, and after the next import the canvas took it. The panel library therefore keeps
the list items it showed open for the element across every import: it reads them at the clear and
opens them again once the panel shows that element after the import (the root the import shows
first keeps the wait, another element ends it). Every panel gets this from `propertiesPanel()`,
beside the editing lock. The panel reads a field in a closed list item as hidden, without opening
it: the restore waits for it like an undrawn field, while a flush or the end of the wait writes
into it, so the input is not lost. The bridged clipboard's focus repair stays as it is: it leaves a focused
field alone, and only a focus on the body, which a text field's restore no longer leaves, reached
the canvas. The peer wins on
the same field: the conflict is decided on the field alone, against the field's start text, its
text before the first key of the waiting input, which the panel records (with nothing waiting a
field shows the document's value; a field with a validation error keeps the start of its earlier
input). A field that changed, an element that is gone or a field the element no longer shows drops
the input with a `LocalInputLoss`; so do input of fields without the focus, a user who clicked,
moved the focus or typed new input meanwhile, a field not drawn in about a second of counted
ticks, and a flush that comes before the panel drew it. The panel announces a redraw before it
renders it, so a field counts as drawn only after its update and a task later, and never the field
the cancel left. While the input is on its way
back the surface reports pending input, and a newer import takes it over, so only one restore ever
writes. The resume returns a promise of its losses, which `ImportCarry` reports when it settles,
without holding up the later participants. The panel library, which knows its fields, reads and
writes them through the slot's put-back members; the kernel reads no call arguments.

Costs: document listeners for the start texts; the put-back reads the panel's public DOM and
CodeMirror's `findFromDOM` (see [Dependencies](dependencies.md#private-upstream-apis)), so a
renamed class drops the input as before; a reopened pop-up comes back at its default size and
place; the holder swallows the keys typed after a dropped input until the user clicks, and it
keeps only typed characters, so Backspace, Delete or an arrow key pressed during the hold is lost;
only text fields are held, so a focused checkbox loses the focus as before; a reopened list item can
show collapsed for a frame, since it opens a task after the panel's redraw; the reopen clicks the item's header,
so a renamed panel class leaves it collapsed again, and the restore then writes into the hidden field
after its wait, which cannot take the focus; after `loadDiagram` or `newDiagram` the kept
list items open again when the user first selects an element with the same id; input of a
second field typed within the debounce is dropped; under imports slower than the 600 ms debounce
a restored edit can go out while a throttled import waits, and the host drops it as stale until
[#3005](https://github.com/Miragon/bpmn-modeler/issues/3005); a `debounceInput` slot without
`cancel` keeps the break, and one without the put-back members drops the input.

### Gestures across a re-import

The import replaces every element, and diagram-js ends a drag
only on `diagram.destroy`, so a running move, connect, resize, waypoint drag, space tool drag,
create, paste or append released on the removed elements throws and leaves the command stack
running: no later edit syncs. The gesture participant ends a drag of a known kind at the clear,
while its old elements are drawn, and starts it again once, after the view restore, through its
own tool on the re-imported elements with the same ids, from the same diagram start point to the
pointer's last position. A restart, not a retargeted drag context, keeps each tool's preview and
rules its own, and the release then edits the re-imported revision, so the host accepts it and
both the gesture and the peer's change stay; ending the drags instead would lose every crossed
gesture until holding the import back ([#3014](https://github.com/Miragon/bpmn-modeler/issues/3014))
works. When the element is gone or refuses the drag, the gesture ends with a `gesture` loss; so
does a waypoint or segment drag on a connection whose waypoint count the peer changed, because the
grabbed index also picks between a reconnect and a waypoint update. A drag no rule knows ends too.
A press that has not passed diagram-js's move threshold is carried the same way but reports no
loss when it ends: it has moved nothing. Pans and tools waiting for a press run on. Costs: a restarted
drag loses state beyond its start arguments; a waypoint drag ends even when the peer's added or
removed waypoint was not the grabbed one; the participant reads `dragging.context()` (prefix,
payload, start point) and the waypoints a waypoint tool keeps from the press, which diagram-js
offers for introspection only, pinned by the kernel's gesture spec.

### Label editor across a re-import

Selection's reset at the clear makes bpmn-js complete an open
label editor into the removed element, which schedules an echo sync of the peer's text and hands
later keys to the canvas, where Backspace deletes the element. The label participant cancels the
editor at the clear, uncommitted, and reopens it last, after the view restore and any other resume,
because a later selection change, viewbox change or command closes it again. It reopens on the
re-imported element with the same id, with the raw typed text (a trailing space included) and the
caret. The peer wins on the same element: when the element is gone or its label differs from the one
the editor opened with, the editor stays closed, the element
leaves the selection, so Backspace deletes nothing, and a `labelEdit` loss names the dropped text.
Reopening on the peer's name instead would append the next keys to it and commit the mix. The same
element is decided on the label alone, so a peer's move of it keeps the typed text, and a name the
peer cleared is a changed label even though bpmn-js then draws no external label shape. Costs: two private members of
diagram-js-direct-editing (`_active` for the element and start text, `_textbox.content`), read
through the kernel's `upstreamInternals/` adapter and pinned by the upstream-shape test, a second
reach to `_textbox` beside the clipboard's; tool shortcuts (`h`, `l`, `s`, `c`) can still take a key
meant for a dropped editor, since the canvas gets the focus back; each re-import closes and reopens
the contenteditable, so an IME composition and the editor's own undo are lost. A text the import
guard rejects never clears, so the editor stays open and editable under the editing lock. It ends in
one of four ways: the next readable text re-imports and the carry reopens it (its resume runs inside
the import, which the `directEditing.activate` veto lets through); the user commits it (Enter, a
press, a drag, a viewbox or selection change), which the lock refuses and reports with the typed
text even after an earlier refusal of the same lock, in the log line always and in the notice when
it is the only drop of the window; Escape cancels it unreported; or the editor is torn down (tab
close, mode switch, engine reload) and the text is lost without a notice, as when unlocked. A commit
of the text it opened with, which diagram-js sends when only an external label's bounds changed, is
refused without a report. Ending the editor at the lock lost the text of every keystroke a typing
peer broke; freezing it would swallow keys silently.

### Search pad across a re-import

diagram-js closes its search pad on `elements.changed` but not on `diagram.clear`, so after an
import an open pad held results and an Escape restore (plane, selection, viewbox) of removed
elements: Enter selected nothing live and Escape threw, since the restored plane's id was taken.
The search participant keeps the pad open: closing it hands the focus to the canvas, so the next
typed key would run a canvas shortcut and Delete would remove the previewed hit, at every peer
change. It empties the results and the restore at the clear and, after the view restore, runs the
query again on the re-imported diagram. The peer wins and a removed id drops out unsaid, as a
search edits nothing: the arrowed-to result stays preselected while it is still a result, else the
first; Escape returns to the plane from before the search, else to the one the import opens on
and leaves the view where the search put it, as the old viewbox belongs to its plane. A search
moves only the view, so it follows the view's rule, not the input's: after a re-import that failed
after the clear it refreshes against what the import drew, and Escape still returns to the
selection from before the search. After `loadDiagram` and `newDiagram` the pad stays open and empty
until the next key, and Escape restores nothing of the replaced document. It is kept under the
editing lock, where find stays. The [DMN DRD](dmn-modeler.md#package-and-api) shares it. Costs: ten
private SearchPad members, read through modeler-browser's `upstreamInternals/` adapter and pinned on
the installed SearchPad; a refresh preselects twice when the held result is not the first.

### A command that throws

diagram-js's `CommandStack` empties its current execution only when `execute`, `undo` or `redo`
returns, so a handler that throws (a drop on a removed shape, a plugin's bug) leaves it open, and
from then on no edit fires `commandStack.changed`: nothing is redrawn or saved, and the next outside
change replaces those edits. The kernel wraps the three calls on every editable surface; when the
outermost one throws with an execution open, it empties the actions and dirty elements and the
trigger, reports the lost edit with the element its outermost action's context names, and rethrows,
so a caller does not go on as if the command ran. A reset at the next import would come too late: it
replaces the edits made in between. The reset fires neither `elements.changed` nor
`commandStack.changed`, so half a command is never saved on purpose. Costs: what the command changed
before it threw stays in the model, drawn only where its handler drew it, and reaches the file with
the next edit's export; an action it completed before the throw stays on the undo stack; the wrap
reads `_currentExecution` through the kernel's `upstreamInternals/` adapter, pinned by the
upstream-shape test.

### The editing lock

The kernel's seventh DI name, `editingLock`, holds a modeler surface read-only while the page
cannot read its document ([A document the page cannot read](webview-protocol-and-sync.md#a-document-the-page-cannot-read)).
The page locks and unlocks it through `editingLockOf(surface)`; the viewer has none. While it
holds, the kernel refuses what the user starts, through the veto events diagram-js already fires
(`editorActions` it does not classify as a view, `popupMenu.open`, `directEditing.activate`,
`drag.start` of every drag but hand and lasso), and every `execute`, an `undo` or `redo` only when
there is one, outside its own load: an add-on's command in the import of a valid text still runs.
Copy, selection, zoom, hand, lasso, find and export stay. The context pad stays closed without a
report, because selecting opens it. At the lock, panel input and a held drag end and are reported as
`importFailed`, since the panel turns read-only and a release would edit; an open label editor stays
(see above). The first refused edit per lock is reported as `refusedEdit`, naming its element; a
refused label commit always is, with its text. Format and
cleanup, its report included, refuse first with `DOCUMENT_UNREADABLE`, which the core words for the
user, instead of reporting a run the lock then refused, and the page's alignment to the origin skips. `@bpmn-io/diagram-js-canvas-lock` was
rejected: it blocks hand, lasso, copy, selection and find, lets programmatic commands through and
fades the canvas with opacity. Cost: the veto events and action names are upstream vocabulary; an
editor action the kernel does not know is refused, and a spec fails until it is classified.

## Consequences and enforcement

The label and search participants and the command-stack wrap read private upstream members,
pinned by the [upstream-shape test](../../packages/bpmn-modeler/src/upstreamShape.browser.spec.ts); the gesture
participant reads `dragging.context()`, pinned by the kernel's gesture spec; the same test pins the
panel DOM and the CodeMirror lookup the panel input put-back reads. The rules are held by
`viewState.spec.ts` and `viewState.browser.spec.ts` (the view kept across a re-import), the kernel
specs beside each participant (`importCarry.spec.ts`, `panelInputCarry.spec.ts`,
`gestureCarry.browser.spec.ts`, `labelEditorCarry.browser.spec.ts`,
`searchPadCarry.browser.spec.ts`), the panel library's
`panelFieldRestore.spec.ts`, `listItemsAcrossImport.spec.ts` and `panelListItemsCarry.spec.ts`, `commandStackRecovery.browser.spec.ts` for the wrap,
`editingLock.spec.ts` and `editingLock.browser.spec.ts` for the lock,
`peerChange.spec.ts`, `heldInputAcrossPatch.spec.ts`, `peerPatch.browser.spec.ts`,
`undoAcrossPatch.browser.spec.ts` and the
designIQ-like peer's thirty changes in `peerPatchChain.browser.spec.ts` for the patch, the gated
`peerPatchBench.browser.spec.ts` for its cost,
`diagramXml.spec.ts`, `diagramTextGuard.spec.ts` and `diagramTextGuard.browser.spec.ts` for the
guard (on every surface it agrees with bpmn-js's import on fixed texts and on each cut of four at a
tag's end, and a rejection leaves no trace), the gated
`importBlock.browser.spec.ts` for its cost, the
[editable-surface contract](../../packages/bpmn-modeler/src/editableSurfaceContract.browser.spec.ts)
and the webview's `peerChange*` and `panelListItem` browser specs.

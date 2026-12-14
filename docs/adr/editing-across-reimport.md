# Editing across a re-import

- Status: accepted
- Last reviewed: 2026-12-14

## Context

An outside change (a text editor, Git, an agent or a peer in a collaborative session) re-imports
the diagram on the same modeler instance. bpmn-js replaces every element on an import, so input
the user has in flight (panel input in its debounce, a running drag, an open label editor) would
otherwise land on removed elements, break the import or wedge the command stack. The surfaces,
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
nothing, so the initial fit runs. The IDE webview and the Orca plugin call it instead of capturing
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

### Input across a re-import

One kernel seam, `ImportCarry`, takes the user's input out of the
editor before any import clears the diagram: a `diagram.clear` listener at priority 2000, above
Selection's reset and `Canvas._clear`, that asks each participant in a fixed order. `diagram.clear`
covers every entry point (`reloadDiagram`, `loadDiagram`, `newDiagram`, a direct `importXML`) and
is the last synchronous point before the importer draws; a cancel in the page's document sync
would leave the async parse in between and reach neither Orca nor npm embedders. Only
`reloadDiagram` resumes, once, after the view restore, in the same order (panel input, gesture,
label editor), and tells each resume whether the import failed; what a resume cannot put back is a
`LocalInputLoss`, one warning line from one builder.

Each loss, and each command the kernel stops below, goes to the reporter as a lost-edit report: its
kind, reason, element id and name and the dropped text. The in-repo `onEditLost` sink gets it
instead of `onWarning`, which otherwise gets the same line; the BPMN page sends it to its host,
which shows the notice ([Telling the user about a lost edit](webview-protocol-and-sync.md#telling-the-user-about-a-lost-edit)).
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
back, on every import. It moves the focus into a hidden holder, not onto the page's body: there
the canvas would take it (the bridged clipboard's focus repair after `selection.changed`), and a
key meant for the field would run a diagram shortcut; Backspace deleted the selected element. The
holder collects the keys typed meanwhile.

After a re-import the focused field's last dropped value goes back into the same field of the
element with the same id, once the panel drew that field again, and waits in the debounce like a
key, so it commits as one normal edit at the imported revision; the focus and caret come back, and
the keys the holder collected are inserted at the caret. A text or FEEL pop-up the input was typed
into reopens with it, since the panel's redraw closes it; a flush meanwhile writes into the field.
A focused field with nothing waiting gets its focus and caret back the same way. The peer wins on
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
only text fields are held, so a focused checkbox loses the focus as before; input of a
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

### A command that throws

diagram-js's `CommandStack` empties its current execution only when
`execute`, `undo` or `redo` returns, so a handler that throws (a drop on a removed shape, a plugin's
bug) leaves it open, and from then on no edit fires `commandStack.changed`: nothing is redrawn or
saved, and the next outside change replaces those edits. The kernel wraps the three calls on every
editable surface; when the outermost one throws with an execution open, it empties the actions and
dirty elements and the trigger, reports the lost edit with the element its outermost action's
context names, and rethrows, so a
caller does not go on as if the command ran. A reset at the next import would come too late: it
replaces the edits made in between. The reset fires neither `elements.changed` nor
`commandStack.changed`, so half a command is never saved on purpose. Costs: what the command
changed before it threw stays in the model, drawn only where its handler drew it, and reaches the
file with the next edit's export; an action it completed before the throw stays on the undo stack;
the wrap reads `_currentExecution` through the kernel's `upstreamInternals/` adapter, pinned by the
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

### Undo

Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y in the BPMN editor run the editor's own command stack, and its
result is written as a normal edit, merged like any other ([Crossing edits](crossing-edits.md)).
Rejected: VS Code's undo of the shared document. Its `custom-editor` handler takes every `undo`
while a custom editor is active, checks no focus, and undoes the document's last change, whoever
made it, so a co-writer's change came undone for everyone
([#2990](https://github.com/Miragon/bpmn-modeler/issues/2990)).

- **The page keeps the chords.** VS Code and Theia forward a key that reaches the frame's window to
  the workbench, after the canvas has undone, so a keybinding alone would undo twice.
  `installUndoKeyGuard` stops every chord VS Code binds to undo and redo on the document, as the
  zoom guard does; ⇧Y, which diagram-js also reads as redo, stays the host's Debug Console. The
  canvas, the properties panel and a code editor take the chord for themselves, another text field
  gets the browser's text undo through `execCommand`, anything else the diagram's undo. The text undo prevents the
  default, so macOS's native Edit menu accelerator cannot undo a second time. Diff and merge panes
  install no guard and keep the document undo, as before.
- **A keybinding covers what the page cannot see**: the editor's tab, and a page still loading.
  It and the palette's Undo and Redo in Diagram ask the focused editor, else the BPMN editor of the
  active tab, since the palette can leave the panel inactive; a pane without a session gets VS
  Code's own undo. Its `when` needs `editorAreaFocus`; an older VS Code in the engine range that
  lacks the key keeps the document undo on the tab.
- **Not routed:** a click on Edit > Undo or Redo and the palette's built-in Undo stay the
  document undo, so they can still take back a co-writer's change. No contribution point reaches
  that menu, and the handler checks no focus. The user guide says so.
- **IntelliJ keeps the text undo in a panel field.** Its `$Undo` reaches the page through
  `installHostEditorActions`, which the page does not tell about the panel, so a field keeps the
  browser's text undo there, as before; in VS Code the panel's own handler undoes the diagram.
- **Clearing.** An import of a host text empties the stack (diagram-js clears it on
  `diagram.clear`); keeping it is the element-level import's job
  ([#2989](https://github.com/Miragon/bpmn-modeler/issues/2989)). A rebuilt page starts empty too:
  a window reload, Reload Webviews, Reload Modeler, a plugin change, an engine switch, or a tab
  moved to another area in the desktop app. The first undo or redo that then finds nothing says
  why, once per reset (`UndoHistoryReset`); a flag in the webview state carries "had history"
  across a rebuild. A language refresh and a switch to or from View clear silently. The hint wraps
  the stack's `undo` and `redo`, since the C7 and C8 panels undo on it past the editor actions.
- **The hint is the page's**, over the canvas, translated and announced politely: it shows where
  the eyes are when a key seems to do nothing, needs no host round trip or status slot, and reads
  the same in every host of the page.
- **A tab switch keeps the history.** The BPMN editor registers with `retainContextWhenHidden`
  in VS Code and the desktop app, so its page lives on behind another tab
  ([#3072](https://github.com/Miragon/bpmn-modeler/issues/3072)): a user working alone lost undo
  on every tab switch. Costs: about 54 MB (PSS) per hidden 281 KB diagram, 14 MB per small one
  (Linux); all BPMN pages share one renderer process, so one crash takes every BPMN tab; retain is
  per view type, so the diff and merge panes are kept too, at pure cost.
- **Closing a tab ends its history**; the reopened page's first empty undo says so
  ([#3088](https://github.com/Miragon/bpmn-modeler/issues/3088)), by a mark the core keeps for one
  window session and up to 512 files (`ClosedEditorHistories`) on a file whose editor closed after
  a held page edit. A first open shows no hint, nor does a file closed before a Reload Window; an
  outside change keeps the mark. Cost: Ctrl+Z after a reopen no longer takes back the last edit.
- **A hidden page imports nothing.** What makes a page kept hidden re-import (an editor's document
  and language, a diff or merge pane's file) waits until it is shown, then goes out once with the
  newest value; the document first, since the language's re-import clears the history silently
  and the document's must still owe the outside-change hint. Theia hides a widget with
  `display: none`, where an import may lay the diagram out wrong (not observed), and a hidden tab
  should cost no CPU. Templates, lint and settings reach the live page without a re-import (a
  template change may redraw shapes there: accepted); a plugin change rebuilds every BPMN page it
  affects, hidden ones too. A page torn down while hidden (DMN, Form) is posted to as before;
  IntelliJ keeps its JCEF page and reports no visibility.
- **Rejected:** falling back to the document undo when the own stack is empty (the core cannot
  tell for sure whose change is on top), and a history kept in the core, also to restore it on a
  reopen (#3089, #3090: about 2,500 lines of timing-sensitive code for a rare path). Parking the
  least recent hidden pages is held in reserve should the memory cost bite.

DMN is in the collaboration scope, and Form follows it where it shares the session code; both
keep the document undo and are not retained for now, deferred under
[#3100](https://github.com/Miragon/bpmn-modeler/issues/3100): dmn-js keeps one stack per view and
clears the DRD's and the table's on a view switch, so an own undo would lose its history on every
switch, and how to answer that is still open. Costs: Ctrl+Z can take back a co-writer's change
([#3073](https://github.com/Miragon/bpmn-modeler/issues/3073)), undo reaches back only to the last
outside change or rebuild, and an undo back to the saved text leaves the tab dirty, since it is a
normal edit.

## Consequences and enforcement

The label participant and the command-stack wrap read private upstream members, pinned by the
[upstream-shape test](../../packages/bpmn-modeler/src/upstreamShape.browser.spec.ts); the gesture
participant reads `dragging.context()`, pinned by the kernel's gesture spec; the same test pins the
panel DOM and the CodeMirror lookup the panel input put-back reads. The rules are held by
`viewState.spec.ts` and `viewState.browser.spec.ts` (the view kept across a re-import), the kernel
specs beside each participant (`importCarry.spec.ts`, `panelInputCarry.spec.ts`,
`gestureCarry.browser.spec.ts`, `labelEditorCarry.browser.spec.ts`), the panel library's
`panelFieldRestore.spec.ts`, `commandStackRecovery.browser.spec.ts` for the wrap,
`editingLock.spec.ts` and `editingLock.browser.spec.ts` for the lock,
`diagramXml.spec.ts`, `diagramTextGuard.spec.ts` and `diagramTextGuard.browser.spec.ts` for the
guard (on every surface it agrees with bpmn-js's import on fixed texts and on each cut of four at a
tag's end, and a rejection leaves no trace), the gated
`importBlock.browser.spec.ts` for its cost, the
[editable-surface contract](../../packages/bpmn-modeler/src/editableSurfaceContract.browser.spec.ts)
and the webview's `peerChange*` browser specs. Undo is held by `undoHistoryReset.spec.ts`,
`closedEditorHistories.spec.ts`, `undoKeyGuard.spec.ts`, `undoAfterOutsideChange.browser.spec.ts`,
`EditorHistoryController.spec.ts`, the manifest contract and the `bpmn-editor` VS Code smoke suite.
The owed posts are held by their domain specs, the store's, the services' and the contract specs,
and the composition specs that pin which editors retain.

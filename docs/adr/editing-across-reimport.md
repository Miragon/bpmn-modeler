# Editing across a re-import

- Status: accepted
- Last reviewed: 2026-12-09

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
again, also when the import throws after it reset the canvas. Before the first load it keeps
nothing, so the initial fit runs. The IDE webview and the Orca plugin call it instead of capturing
the view themselves.

### Input across a re-import

One kernel seam, `ImportCarry`, takes the user's input out of the
editor before any import clears the diagram: a `diagram.clear` listener at priority 2000, above
Selection's reset and `Canvas._clear`, that asks each participant in a fixed order. `diagram.clear`
covers every entry point (`reloadDiagram`, `loadDiagram`, `newDiagram`, a direct `importXML`) and
is the last synchronous point before the importer draws; a cancel in the page's document sync
would leave the async parse in between and reach neither Orca nor npm embedders. Only
`reloadDiagram` resumes, once, after the view restore, in the same order (panel input, gesture,
label editor), and tells each resume whether the import failed; what a resume cannot put back is a
`LocalInputLoss`, one warning line from one builder. After a re-import that failed after the clear
no participant puts input back: the diagram is half drawn, so a restarted drag or a reopened editor
would edit elements the next import replaces again; each participant only reports its loss, with
the failed import as the reason (`restoresInputAfter`). `loadDiagram`, `newDiagram` and a direct
`importXML` drop what was captured unsaid: they replace the document, so no edit to a revision of
it was lost. A participant that throws, in capture or resume, is reported and does not abort the
import. The page's document sync holds back an edit made while a host import runs, a resume's
included, and sends it once the import ended, at the revision imported. Properties-panel input
still waiting in its debounce is the first participant and is dropped, not applied: it was typed
against the revision the import replaces, and applied inside the import it lands on removed
elements, adds an implicit root and breaks the import or every later export. The peer wins on the same element. The panel's
text fields also commit on blur outside the debounce, and removing a focused field fires that
blur, so the cancel takes the focus out of a focused panel field with its blur commit held back.
It does so on every import, not only when it dropped input: the blur commits the trimmed value,
which differs from an applied value with an edge space. The panel library, which knows its entries'
call shapes, reads each dropped value's text; the kernel reads no call arguments. Costs: input
typed while a peer changes another element is dropped too until
[#3012](https://github.com/Miragon/bpmn-modeler/issues/3012) puts it back, a focused panel field
loses the caret on every import (in the measured name-field cases the re-render took it anyway),
and the user sees only a log line (`onWarning`, else `console.warn`) until
[#3006](https://github.com/Miragon/bpmn-modeler/issues/3006); a `debounceInput` slot without
`cancel` keeps the break.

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
Pans and tools waiting for a press run on. Costs: a restarted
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
the contenteditable, so an IME composition and the editor's own undo are lost; a parse failure
happens before the clear, so the view restore still commits the editor
([#2988](https://github.com/Miragon/bpmn-modeler/issues/2988)).

### A command that throws

diagram-js's `CommandStack` empties its current execution only when
`execute`, `undo` or `redo` returns, so a handler that throws (a drop on a removed shape, a plugin's
bug) leaves it open, and from then on no edit fires `commandStack.changed`: nothing is redrawn or
saved, and the next outside change replaces those edits. The kernel wraps the three calls on every
editable surface; when the outermost one throws with an execution open, it empties the actions and
dirty elements and the trigger, warns (`onWarning`, until
[#3006](https://github.com/Miragon/bpmn-modeler/issues/3006) shows a notice) and rethrows, so a
caller does not go on as if the command ran. A reset at the next import would come too late: it
replaces the edits made in between. The reset fires neither `elements.changed` nor
`commandStack.changed`, so half a command is never saved on purpose. Costs: what the command
changed before it threw stays in the model, drawn only where its handler drew it, and reaches the
file with the next edit's export; an action it completed before the throw stays on the undo stack;
the wrap reads `_currentExecution` through the kernel's `upstreamInternals/` adapter, pinned by the
upstream-shape test.

## Consequences and enforcement

The label participant and the command-stack wrap read private upstream members, pinned by the
[upstream-shape test](../../packages/bpmn-modeler/src/upstreamShape.browser.spec.ts); the gesture
participant reads `dragging.context()`, pinned by the kernel's gesture spec. The rules are held by
`viewState.spec.ts` and `viewState.browser.spec.ts` (the view kept across a re-import), the kernel
specs beside each participant (`importCarry.spec.ts`, `gestureCarry.browser.spec.ts`,
`labelEditorCarry.browser.spec.ts`), `commandStackRecovery.browser.spec.ts` for the wrap, the
[editable-surface contract](../../packages/bpmn-modeler/src/editableSurfaceContract.browser.spec.ts)
and the webview's `peerChange*` browser specs.

# Undo in the editors

- Status: accepted
- Last reviewed: 2026-12-13

## Context

A co-writer (a peer in a collaborative session, an agent, another editor) can change the file an
editor shows. VS Code's undo of the shared document takes back whatever changed last, so it can take
back someone else's change. The re-import that shows an outside change is in
[Editing across a re-import](editing-across-reimport.md); the host's document sync is in
[Webview protocol and sync](webview-protocol-and-sync.md); a page edit that crossed an outside
change is merged as in [Crossing edits](crossing-edits.md).

## Decision

### The page's own stack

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
  moved to another area in the desktop app. Where the core keeps the own-edit history (below), an
  undo or redo the emptied stack cannot take asks it. The first one that then finds nothing on the
  page and in the core says why, once per reset (`UndoHistoryReset`); a flag in the webview state
  carries "had history" across a rebuild. A language refresh and a switch to or from View clear silently. The hint wraps
  the stack's `undo` and `redo`, since the C7 and C8 panels undo on it past the editor actions.
- **The hint is the page's**, over the canvas, translated and announced politely: it shows where
  the eyes are when a key seems to do nothing, needs no host round trip and no status slot (which
  IntelliJ would have to place), and reads the same in every host of the page, IntelliJ and the
  desktop app included.
- **A tab switch keeps the history.** The BPMN editor registers with `retainContextWhenHidden`
  in VS Code and the desktop app, so its page lives on behind another tab
  ([#3072](https://github.com/Miragon/bpmn-modeler/issues/3072)): a user working alone lost undo
  on every tab switch. Costs: about 54 MB (PSS) per hidden 281 KB diagram, 14 MB per small one
  (Linux); all BPMN pages share one renderer process, so one crash takes every BPMN tab; retain is
  per view type, so the diff and merge panes are kept too, at pure cost. A closed tab is the core's
  history's case (below).
- **A hidden page imports nothing.** What makes a page kept hidden re-import (an editor's document
  and language, a diff or merge pane's file) waits until it is shown, then goes out once with the
  newest value; the document first, since the language's re-import clears the history silently
  and the document's must still owe the outside-change hint. Theia hides a widget with
  `display: none`, where an import may lay the diagram out wrong (not observed), and a hidden tab
  should cost no CPU. Templates, lint and settings reach the live page without a re-import (a
  template change may redraw shapes there: accepted); a plugin change rebuilds every BPMN page it
  affects, hidden ones too. A page torn down while hidden (DMN, Form) is posted to as before;
  IntelliJ keeps its JCEF page and reports no visibility.
- **Rejected:** falling back to the document undo when the own stack is empty: the core cannot
  tell for sure whose change is on top. Parking the least recent hidden pages is held in reserve
  should the memory cost bite.

DMN and the form editor keep the document undo and are not retained
([#3073](https://github.com/Miragon/bpmn-modeler/issues/3073)): outside the collaboration scope,
and dmn-js keeps one stack per view. Costs: undo reaches back only to the last outside change or
rebuild, and an undo back to the saved text leaves the tab dirty, since it is a normal edit.

### The core's own-edit history

Where the core counts the document's revisions (VS Code and the desktop app), it keeps each
document's own edits by URI for the window's lifetime (`OwnEditHistories`), and an undo or redo the
page's stack cannot take (after a rebuilt page, a re-import of a language or mode, a closed tab)
asks it ([#3088](https://github.com/Miragon/bpmn-modeler/issues/3088)). This reverses the earlier
rejection of a history kept in the core: users had undo after closing and reopening a tab through
VS Code's document undo until #2990 gave that up, and a history of own texts brings it back without
its flaw. The VS Code retention adapter follows in #3088's last PR; until then every closed history
is kept.

- **Own texts only.** The history holds the texts the page synced, placed by the command-stack moves
  each sync and save flush carries with its text (`historyMoves`), so an undo after a page undo goes
  to the text before both edits, not forward again; moves it cannot read set a checkpoint. One whole
  text is kept at the cursor and a reversible `minimalReplacement` between stored neighbours, all with
  the page's line breaks, so a CRLF file's first step is not the whole file; a line-diff codec was
  rejected, the minimal replacement already has its home in the kernel.
- **Never a peer's change.** A step is a forward write of an earlier own text at the revision the
  document holds, guarded as the core's echo; VS Code refuses it if the document changed meanwhile.
  It is written only while the document holds the cursor's text. An outside change resets the
  history to a checkpoint, read where `EditorDocumentSync.read` reads it, never at the core's own
  writes. Every guarded core write settles through `EditorDocumentSync.writeAsCore`: it advances the
  revision only when the document holds the text at the revision it was written at, and places the
  text, a step for a history step and a checkpoint for a merged crossing edit, an engine-version
  write or a new file's model; a sync whose revision moved during its write adds none. The page holds
  its edits while it waits for a step, so its edit never crosses the core's own step; one that does
  is merged and sets a checkpoint.
- **A closed tab.** The history is parked when its editor closes and resumed only when the reopened
  document holds the same text, as VS Code restores a closed model's stack only on the same text. A
  sync or step whose editor closed while it was written still lands in the parked history. The host
  answers whether it keeps a closed history for the document's scheme (`UndoHistoryRetentionPort`):
  VS Code's adapter keeps `file`, `vscode-remote` and `vscode-userdata` documents while
  `files.restoreUndoStack` is on; a host without that port keeps every one. A history that is
  dropped, evicted or not kept leaves its cause, and the first undo that finds nothing says so once
  (`OwnHistoryStepUnavailableQuery`): no loss is silent.
- **Bounds.** 8 Mi characters per history (the oldest steps go; the page still holds them while it
  is open, and after a reopen the first undo past them tells the closed editor) and 16 Mi across
  closed ones (the earliest closed goes, leaving its cause).
- **The page's side.** The BPMN page notes each `commandStack.changed` call (execute, undo, redo; a
  clear is none) in a `HistoryMoveLedger` while the newest host file offers the history
  (`ownHistory`), so IntelliJ's wire is unchanged. A sync or a save's export takes the moves in the
  task that reads the text, before its first await, so a command run while the export is awaited
  goes with the next text; an export that fails puts them back. A save first sends the sync it owes,
  panel input it applied included: the core queues a sync on arrival but a save's write only after
  the reply, so a sync without its moves that overtook the save would overwrite the step before it.
  A host import drops the moves noted before it: they made a text it replaced; a command the import
  ran is kept. Ctrl+Z, Ctrl+Shift+Z and the panels reach the stack's wrapped `undo` and `redo`, which
  ask the core (`TakeOwnHistoryStepCommand`) when the stack holds no step and the core offers the
  history (`historyStepAsksHost`). The page first sends its pending sync, so the core takes the step
  behind it, and holds its edits under an inert lock until the step's text was imported or the core
  answered `OwnHistoryStepUnavailableQuery`, at most `HOST_REPLY_TIMEOUT_MS`: an edit that crossed
  the step would be merged and end the history there. While a step is unanswered every undo and
  redo goes to the core too, since the inert lock stops no key the document hears, nor a host
  command. The core answers each ask once and in order, so the page pairs answers with asks by
  order (`OwnHistoryAsks`) and needs no request id; the late answer of an ask that timed out is that
  ask's, not a newer one's. The lock gives the focus back on release (`focusKeepingLock`): an inert
  body blurs the canvas, and diagram-js hears its keys only while the canvas has the focus.
- **One hint per reset, the core's cause first.** A file flagged `ownHistoryStep` owes no
  outside-change hint at its import, unless an ordinary file folded it into its own import, and it
  clears what the page owed: the history the page lost was not lost. When the core finds no step it
  tells its own cause (`editorClosed`, `outsideChange`), else the page tells its own
  (`outsideChange`, `pageReloaded`), once. Asking the core needs no hint of the page's on the way.
- **Hosts.** IntelliJ keeps none: its revisions are the host's, and its page dies with its editor, so
  it never had a restore; Orca has no core session. The desktop app's flush before a tab move or a
  shutdown writes an unsynced export into Theia's model itself, without moves, which the core reads
  as an outside change: the history resets there and says so. DMN and Form can opt in
  ([#3073](https://github.com/Miragon/bpmn-modeler/issues/3073)): they pass `OwnEditHistories` to
  `EditorDocumentSync`, route `TakeOwnHistoryStepCommand` to `runOwnHistoryStep` with their render,
  add `ownHistoryOffer` to their file query, and their page sends moves and asks.

Costs: one whole text per open or parked document plus the replaced spans; a step is as coarse as a
sync; each step is one document edit plus a re-import of the page; a save waits for the sync it
owes; Don't Save on close no longer
brings the discarded edits back after reopening (the revert reads as an outside change, which the
core cannot tell from a peer's); an undo cannot cross an engine-version change; a window reload
loses every history, as VS Code's.

## Consequences and enforcement

Undo is held by `undoHistoryReset.spec.ts`, `undoKeyGuard.spec.ts`, the webview's
`undoAfterOutsideChange.browser.spec.ts`, `EditorHistoryController.spec.ts`, the manifest contract
and the `bpmn-editor` VS Code smoke suite. The owed posts are held by their domain specs, the
store's, the services' and the contract specs, and the composition specs that pin which editors
retain. The own-edit history is held by `ownEditHistory.spec.ts`, `closedHistories.spec.ts`,
`OwnEditHistories.spec.ts`, `OwnHistoryStep.spec.ts`, the own-history cases of
`EditorDocumentSync.spec.ts`, `BpmnModelerService.spec.ts` and `BpmnEditorFeature.spec.ts`, and the
surface coverage tables, which route `TakeOwnHistoryStepCommand` only where the history is kept. The
page's side is held by `historyMoveLedger.spec.ts`, `historyStepAsksHost.spec.ts`, the move cases of
`webviewDocumentSync.spec.ts` and `flushResponder.spec.ts`, the `focusKeepingLock` cases of
`inertLock.spec.ts`, `ownHistoryAsks.spec.ts`, `ownHistorySteps.spec.ts`,
`surfaceUndoHistory.spec.ts`, the webview's `ownEditHistory.browser.spec.ts` against the emulated
host's copy of the core's rule (`testing/hostOwnHistory.ts`, which the webview cannot import), and
the `bpmn-editor` smoke cases for Reload Modeler and a closed and reopened tab.

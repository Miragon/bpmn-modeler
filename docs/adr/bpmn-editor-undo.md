# BPMN editor undo

- Status: accepted
- Last reviewed: 2026-12-15

## Context

VS Code's custom-editor undo works on the shared document, so under live sync it undoes whoever
changed the document last. The BPMN page keeps its own command stack, which an import of an outside
change empties ([Editing across a re-import](editing-across-reimport.md)); how the page and the
host exchange documents is in [Webview protocol and sync](webview-protocol-and-sync.md).

## Decision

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
- **A keybinding covers what the page cannot see**: the editor's tab, a page still loading, and
  any focus outside the editor area (a list, tree or panel), since VS Code's handler reads no focus
  ([#3115](https://github.com/Miragon/bpmn-modeler/issues/3115)). Its `when` is the active BPMN tab
  minus the surfaces whose own undo VS Code runs first: a text input (`inputFocus`, which a code
  editor, the find widget and the terminal's input also set; `terminalFocus` is said outright) and
  the Explorer (`filesExplorerFocus`), unless `explorer.enableUndo` is off, which stops VS Code's
  Explorer undo. It names no focus key a host might lack: the desktop app has
  no `editorAreaFocus`; there a focused view clears `activeCustomEditorId`, and Theia's own undo,
  which follows the current widget, then finds no custom editor either. It
  and the palette's Undo and Redo in Diagram ask the focused editor, else the BPMN editor of the
  active tab, since the palette can leave the panel inactive; a pane without a session gets VS
  Code's own undo.
- **Not routed:** a click on Edit > Undo or Redo and the palette's built-in Undo stay the
  document undo, so they can still take back a co-writer's change. No contribution point reaches
  that menu, and the handler checks no focus. Nor does the key in the Explorer: VS Code undoes a
  file operation there and, with none left, the document; no context key says whether one is
  left. The user guide says both. Cost: a text field in another extension's webview view gets the
  diagram's undo while a BPMN tab is active, since the workbench sees the frame, not the field, so
  `inputFocus` is false. The extension's own Deploy and Add-ons views keep the chord in a text field
  for its text undo (`installTextUndoKeyGuard`, the text half of the editor's guard)
  ([#3127](https://github.com/Miragon/bpmn-modeler/issues/3127)).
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

DMN and Form keep the document undo and are not retained for now, though DMN is in the collaboration
scope; deferred under [#3100](https://github.com/Miragon/bpmn-modeler/issues/3100), since dmn-js
keeps one stack per view and clears it on a view switch. Costs: Ctrl+Z can take back a co-writer's
change ([#3073](https://github.com/Miragon/bpmn-modeler/issues/3073)), undo reaches back only to the
last outside change or rebuild, and an undo to the saved text leaves the tab dirty.

### Proposed: one source of truth for a hidden page

**Status: proposed**, tracked in [#3141](https://github.com/Miragon/bpmn-modeler/issues/3141). It
replaces "A hidden page imports nothing" once built.

A page kept hidden and owed its document is alive but stale: senders, commands and host heuristics
written for "alive means current" or "hidden means torn down" act on it, and each single fix opened
another path ([#3117](https://github.com/Miragon/bpmn-modeler/issues/3117)). The page stays retained
for the undo history of a user working alone, under four rules:

- **The document is the only truth.** Every edit is in the document within one debounce, whichever
  tab is visible; where no page takes a script-tab edit, the core writes it into the text. Nothing
  waits for a tab to be shown, so save, deploy and close need no write-back of their own.
- **A hidden page is never stale.** Either it keeps importing, as IntelliJ's page does, or the host
  parks it (blanks it and reports it `unloaded`) once the document changes past it, and it boots
  when shown. Open until [#3144](https://github.com/Miragon/bpmn-modeler/issues/3144) has measured
  both: importing costs the renderer all BPMN pages share and relies on a hidden page that Theia
  hides with `display: none` and Chromium throttles; parking costs a boot on show and its own
  lifecycle. Either way an outside change ends the history, as an import of a shown page does.
- **Commands act only on a shown diagram.** A command that posts to the page shows the diagram
  first or refuses, decided in one place.
- **The core keeps the text of the revision a live page syncs at**, however many follow, so the
  page's next edit always has its merge base (built in
  [#3133](https://github.com/Miragon/bpmn-modeler/pull/3133)).

Rejected: holding script-tab edits until the page is shown (saves, deploys and a close missed
them), and fixing each sender of a stale page on its own.

## Consequences and enforcement

Undo is held by `undoHistoryReset.spec.ts`, `closedEditorHistories.spec.ts`, `undoKeyGuard.spec.ts`,
`textUndoKeyGuard.spec.ts`, the two views' `textUndo.browser.spec.ts`,
`undoAfterOutsideChange.browser.spec.ts`, `EditorHistoryController.spec.ts`, the manifest contract
and the `bpmn-editor` VS Code smoke suite. The owed posts are held by their domain specs, the
store's, the services' and the contract specs, and the composition specs that pin which editors
retain.

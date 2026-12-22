# BPMN editor undo

- Status: accepted
- Last reviewed: 2026-12-22

## Context

VS Code's custom-editor undo works on the shared document, so under live sync it undoes whoever
changed the document last. The BPMN page keeps its own command stack, which a full import of an
outside change empties ([Editing across a re-import](editing-across-reimport.md)); how the page and
the host exchange documents is in [Webview protocol and sync](webview-protocol-and-sync.md).

## Decision

Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y in the BPMN editor, and Edit > Undo and Redo, run the editor's own
command stack, and its result is written as a normal edit, merged like any other
([Crossing edits](crossing-edits.md)).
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
- **The menu's undo is the diagram's too** ([#3071](https://github.com/Miragon/bpmn-modeler/issues/3071)).
  VS Code's Edit > Undo and Redo, the palette's Undo and Redo and a code editor's context-menu Undo run
  the built-in `undo` and `redo`, which no contribution point reaches. An extension may register a
  command under a built-in id, and the last registration wins; so while the active tab is a BPMN
  editor with a session, the extension holds `undo` and `redo` and takes the keys' step. Any other
  case, and a code editor's context-menu undo, which names its text (`editorHistoryRoute`), goes on to
  `default:undo` and `default:redo`, VS Code's own; so does Undo in Diagram without a diagram, which
  would otherwise call itself. Held only while a BPMN tab is active, so a text editor's undo takes no
  extension host round trip. The keys the diagram binding leaves out would now reach the held `undo`,
  so a text input (not the terminal) and the Explorer, unless `explorer.enableUndo` is off, bind them
  to `default:undo` and `default:redo`. The desktop app's Edit menu runs Theia's `core.undo`, which a
  plugin's `undo` never reaches: there an undo handler between Theia's custom-editor handler (190) and
  a DOM input's (1000) sends a BPMN tab's step to Undo in Diagram. Rejected: writing the old text back
  after VS Code reports an undo (every listener and designIQ already saw the revert, the write-back is
  a second broadcast, and the next Edit > Undo reverts it again), and a non-text custom editor with its
  own undo edits (the sync rests on the shared text document, which designIQ edits). Costs: it rests
  on two undocumented VS Code behaviours, the last registration winning and the `default:` ids, both
  present from 1.60 to 1.152 and held by the smoke suite; another extension holding `undo` in the same
  extension host refuses the takeover (logged once; the keys still route); with the focus in a text
  input or the Explorer, Edit > Undo and the palette's Undo undo the diagram, as the extension host
  cannot read the focus; and the `default:undo` bindings outrank a more specific built-in binding of
  the keys in an input while a BPMN tab is active.
- **Not routed:** the key in the Explorer: VS Code undoes a file operation there and, with none left,
  the document; no context key says whether one is left. The user guide says so. Cost: a text field
  in another extension's webview view gets the diagram's undo while a BPMN tab is active, since the
  workbench sees the frame, not the field, so `inputFocus` is false. The extension's own Deploy and
  Add-ons views keep the chord in a text field for its text undo (`installTextUndoKeyGuard`, the text
  half of the editor's guard) ([#3127](https://github.com/Miragon/bpmn-modeler/issues/3127)).
- **IntelliJ keeps the text undo in a panel field.** Its `$Undo` reaches the page through
  `installHostEditorActions`, which the page does not tell about the panel, so a field keeps the
  browser's text undo there, as before; in VS Code the panel's own handler undoes the diagram.
- **Clearing.** A full import erases the history; a patch keeps the steps that hold nothing the
  peer changed. A full import of a host text empties the stack (diagram-js clears it on
  `diagram.clear`). A canvas patch for one
  ([#2989](https://github.com/Miragon/bpmn-modeler/issues/2989)) keeps the elements, business
  objects and DI the steps hold, so it drops only the steps the peer's change, with its cascades,
  touches (`trimmedHistory`): one that holds the existence of an element the change adds, removes
  or draws anew, or of anything that comes back with it (its DI, its plane, what it contains), an
  id a step gives or takes back, one flow node's place in one lane that a lane update changes, the
  geometry of an element a geometry command holds (both ends of a held connection included, as
  reverting a layout or a label resize is absolute), the geometry of a parent or host a step puts
  an element into or takes it out of (a create, a delete, a paste, a replace, a move between
  containers, an attach or detach: their undo and redo place the element at absolute coordinates),
  an element a step creates, deletes, replaces, moves or resizes when the peer put something into
  it, onto it or at it or took it away (a child, a flow, a boundary event, a lane; a swap of the
  root holds the root alike) or refers to what comes with it (a group's category value, an error
  our panel edit added: undoing it would leave the peer's reference to nothing), or the same
  property key of the same element as a property command (a label's through bpmn-js's label
  attribute, so a group's is its category value's `value`). No conflict: a create beside the
  peer's element, a connection to another child of the same container, and the order of a list
  alone. A peer's change of what an element holds but the canvas does not draw (documentation, an
  extension element, a condition, an attribute) holds its property's key and the type of each
  element without an id it replaces; a command names a change inside one by the property under its
  type (`bpmn:Documentation.text`) and by the type, under the nearest element with an id, found
  where the command's element contains it when the panel or the script editor created it without a
  `$parent`. The patch copies such a value, so a step that edited the old one, or a redo that
  would add an attribute to it, would write into a detached element and change nothing. A label
  stands for its target, also once its delete cleared the link. A create, delete or replace holds
  every aspect of its element: undoing a create would drop the peer's edit of the new element and
  undoing a replace its rename. A command the rule does not know holds every aspect of what its
  context names and the geometry of every container it names. The newest conflicting undo step
  goes with every older one and the first conflicting redo step with every later one, so what
  stays undoes and redoes in the order it was made. The trim fires no `commandStack.changed`,
  which would sync the peer's text back as our edit. A history diagram-js keeps otherwise than the
  kernel reads it clears the whole stack (reported). Why: keeping the whole stack reverted the
  peer's change or threw in 235 of 919 patched cells of the matrix; with the rule none did
  (`undoAcrossPatch.browser.spec.ts`: a peer's rename, move, resize or waypoints in bpmn-js, or a
  move or rename written into the text, against 22 kinds of our edits, among them sub-process,
  boundary-host and label edits, on elements no step holds, held ones and neighbours, with steps
  on either side; a peer's append, delete, replace or boundary event against the same edits; a
  text the parse warns about; a peer's documentation, attribute or extension property against our
  property edits; `undoAcrossPatchPool.browser.spec.ts`: a pool with lanes). A cell also fails on
  an undo or redo that changes nothing. `structuralHistory.browser.spec.ts` plays random sessions
  of two people, with a control without a peer and planted faults it must find. That is the
  guarantee's scope: an edit or a container neither covers is held by the rule's reading of its
  command, not by a test. It takes about 1 ms with 175 steps at 2000 nodes. Rebasing the steps
  over the peer's change (as ProseMirror does) would keep more of them; the matrix found no case
  the trim leaves unsafe. Costs: the rule reads diagram-js's private history and each command's
  context (pinned by the upstream-shape test) and is conservative: some trims drop a step that
  keeping would have left safe, and a move of a pool or a sub-process drops every step that
  touched what it holds. Undoing our own id change after a peer referenced the new id takes that
  reference along to the old one. An element an undo puts back into a list goes beside the
  neighbours it had, wherever the peer's text has them now, one the peer left alone before one it
  replaced, so the order of siblings can differ from an import of the same model; a create we redo
  goes to the end ([what an edit writes](crossing-edits.md#what-an-edit-writes),
  `undoTextAcrossPatch.browser.spec.ts`). After a patch, an element an undo puts back is written
  where the remembered DI order of the incoming text leaves it, so its DI line can sit elsewhere
  in the file than after the same undo without a patch. Spike
  [#3037](https://github.com/Miragon/bpmn-modeler/issues/3037) kept the history across a full
  import in two ways, the page replaying its own edits across the import and, too slowly, an undo
  as a revert merge on the host; both were rejected ([Merging crossing edits per
  element](element-level-merge.md#alternatives-rejected)). A rebuilt page starts empty too: a
  window reload, Reload Webviews, Reload Modeler, a plugin change, an engine switch, or a tab
  moved to another area in the desktop app. The first undo or redo that then finds nothing says
  why, once per reset (`UndoHistoryReset`); a patch owes it only when it dropped a step. A flag in
  the webview state carries "had history" across a rebuild. A language refresh and a switch to or
  from View clear silently. The hint wraps the stack's `undo` and `redo`, since the C7 and C8
  panels undo on it past the editor actions.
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
- **A hidden page keeps importing, at a slower cadence.** A page kept hidden gets every render of
  its document, marked hidden (`BpmnFileQuery.hidden`), and imports a stream no sooner than `max(4
  s, 6 × its last import)` after the last import, where a shown page waits `max(300 ms, its last
  import)`. Script tabs edit through the page, so a stale page reported data from an old text (a
  script gone, which closes its tab). Once shown, the page gets the newest text again unmarked and
  imports it at once, right after a running import, or nothing when it already holds that revision,
  so its history stays. A page whose edit may still come back merged (a script tab typed into over
  it) waits only the shown window, from the edit up to the import after the first one that started
  after it, since that one may have crossed the edit's sync: an import of a text that crossed an
  edit drops it from the page, and every later edit clashed with the merged one and was dropped
  until the page imported the merge, seconds later. An edit moves a text that already waits for
  the hidden window to a shown window after the edit, not sooner: the edit's sync goes out first,
  and the host's merge of the two comes within that window and imports in place of the text (an
  import queued in the edit's own task ran ahead of its sync and lost the edit). Only the post's
  mark tells a show; an edit shortens the window and skips none. The
  core decides only hidden or shown (`documentDelivery`); the page owns the windows
  (`importWindowMs`, `importCadence`). Why the slower cadence: all BPMN pages share one
  renderer (VS Code gives a view type one origin), so a hidden import freezes every visible BPMN tab
  for its length; with a peer typing into a hidden 2000-node diagram a visible tab was stuck 35 s a
  minute at the shown cadence and 10–12 s at the hidden one
  ([#3144](https://github.com/Miragon/bpmn-modeler/issues/3144)). Theia hides a tab with
  `visibility: hidden`, so a hidden import lays the diagram out right; a collapsed bottom panel is
  reported visible and keeps the shown cadence
  ([#3150](https://github.com/Miragon/bpmn-modeler/issues/3150)). Costs: a hidden page lags the
  document by up to its window plus one import, and an outside change imported while hidden ends the
  history as on a shown page. The language and a diff or merge pane's file still wait until the page
  is shown, then go out once with the newest value, after the document: their re-import clears the
  history silently, and a stale label language or pane costs nothing while hidden. Templates, lint
  and settings reach the live page without a re-import (a template change may redraw shapes there:
  accepted); a plugin change rebuilds every BPMN page it affects, hidden ones too, but a parked one
  boots with it once shown (next rule). A page torn down while hidden (DMN, Form) is posted to as
  before; IntelliJ and Orca report no visibility, so their page counts as shown. Script-tab edits
  reach the page, which syncs each at the revision it last imported: the page sends the text it
  imported with its first sync, however many follow ([Base of a page
  edit](crossing-edits.md#base-of-a-page-edit)), and each edit is in the `.bpmn` at once
  ([#3117](https://github.com/Miragon/bpmn-modeler/issues/3117)). Holding the edits until the page
  is shown was rejected: saves, deploys and closing the hidden diagram missed them.
- **A heavy hidden page is parked.** A page kept hidden whose imports take longer than 1 s, by the
  median of its last five with hysteresis (heavy above 1 s, light again below 750 ms), and which
  imported every text it was sent, is parked by the next render instead: the core waits for a save's
  flush on its way, flushes the page's edits destructively, and has the host blank the page and
  report it `unloaded`; it boots with the newest text once shown. Why: the cadence sets how often
  the shared renderer freezes, not how long, and each freeze lasts one import (1.3 s at 2000 nodes,
  [#3144](https://github.com/Miragon/bpmn-modeler/issues/3144)); parking also frees the page's heap.
  Parking never risks an edit the page holds: a page that has not imported its last text, a flush
  answer that did not drain every edit (unavailable, a host text waiting, a timeout) or a tab shown
  at any time meanwhile, since a command may have edited it, gives the park up and renders as
  before. While the park flushes, the page still takes posts: a park that gives up keeps it, and
  nothing would post again what was kept from it. Only the render and what edits the page wait: a
  script-tab edit is written by the core (next rule), as on a parked page, and an element-ID rename
  or a picked script language, which only the page can make, waits for the park to end and for a
  kept page behind the core (next rule) to import the core's text, then is posted to it. A page the
  park blanked, or one that reloads, boots again or closes meanwhile, takes neither: the rename
  asks the user to show the diagram, and the picked language is not written, only logged. Only
  where the core counts the revisions and the host can blank a page (VS Code, the desktop app);
  IntelliJ and Orca keep importing. The blank page answers Theia's own flush clean,
  since it holds no edit. A collapsed Theia bottom panel is reported visible and is never parked.
  Costs: the undo history ends at the park (the booted page says it was closed or reloaded), a
  parked page pays one import on show, and a script language picked while a park blanks the page
  is lost; the next open asks again.
- **A script-tab edit no page takes is written by the core.** Where the post finds the page torn
  down, reloading ([Architecture and hosts](architecture-and-hosts.md)) or unreachable, the core rewrites the
  script in the current text through bpmn-moddle, writes it at that text's revision and advances
  the revision, so a page that synced on the older text has its edit merged, not written over
  ([#3143](https://github.com/Miragon/bpmn-modeler/issues/3143)). The edit goes over the script
  the tab last agreed on with the document, or one it posted to a page since; a script changed
  outside is kept, shown in the tab and named in the lost-edit notice
  ([Lost-edit notices](lost-edit-notices.md)), and a script gone from the document closes its
  tab. A file the user opened from the script folder agrees on nothing and writes over any
  script. A flush drains the tabs' waiting edits first, so save and deploy carry the last
  keystroke; closing the diagram writes nothing back. Once the core handled an edit, whatever
  became of it (written, overtaken by an outside change, already held, refused, failed), or merged
  a page's sync into a change that crossed it, the page takes edits again only once it reported
  importing the revision the document was left at, or booted and asked for its document: a page
  behind it, such as one a park kept or a shown one that imported a peer's text before the merge
  of its own keystroke, applies an edit to its older text and syncs it at that revision, so the
  crossing merge would drop the user's newest keystrokes as a conflict with their own edit or the
  script the tab was set to. The rule reads the document, not the write's outcome, so no outcome
  slips past it.
  Until then the core keeps writing them. Only where the core counts the revisions
  (VS Code, the desktop app); IntelliJ drains before its flush, and its old page takes posts until
  Kotlin flushed it. An edit neither a page took nor the core wrote (the write threw, the host
  refused it, or IntelliJ's page was unreachable) is named in the lost-edit notice and kept: the
  tab sends it again when the page loads and before a flush, unless a newer edit of the tab is on
  its way. Rejected: only logging it, which left the tab showing text the file lacked, with Save
  reporting success.
  Costs: an edit still in its 300 ms pause when the diagram closes is lost, and so is a kept
  unwritten one; a notice can name an edit a later try writes after all; a save drains through
  one moddle round-trip per waiting tab (logged at debug level); an edit a page took but dropped
  before syncing can make the next one read as an outside change and be refused; a page that
  restarts for an engine-version change is not marked reloading, so an edit in that window is
  posted and lost; a page kept hidden behind the core has every edit written by the core, each a
  moddle round-trip and a render, until its next import at the hidden cadence, and an element-ID
  rename on it waits for that import.
- **A page's report of a script is judged by its revision.** The page reports a script an import
  or a canvas change touched, at the revision its model stood on
  ([Webview protocol and sync](webview-protocol-and-sync.md)). Per tab, the core keeps the newest
  revision known to hold the tab's script: its own write of a tab edit, a report it showed, and
  the newest page edit the document holds, written or merged. A report made on an older text is
  stale and ignored; one of the tab's newest script is an echo; any other is a change of the model,
  which the tab shows (a removal closes it) and drops its waiting keystroke for. A page reports
  only a script that differs from what its model held, so an import that reported none of a tab's
  script counts as a report of the script the page last held, which the core keeps per tab from
  the page's reports and the edits it took; a page that boots holds a script the core does not
  know until it reports one. Why: without the revision, an import of a text older than the core's
  write read as an outside change and set the tab back; a page behind the core imports exactly
  such texts, and a shown page whose sync of a keystroke crosses a peer's change imports the
  peer's text before the merge, which set the tab back and lost the keystrokes typed meanwhile
  ([#3099](https://github.com/Miragon/bpmn-modeler/issues/3099)). Reading the document instead,
  and keeping any script the tab once had, was rejected: an outside revert to such a script was
  lost and the next edit wrote over it. The rule lives in `ScriptAgreement.report`; a report waits
  for the syncs ahead of it in the editor queue and the tab's edit on its way, so it is judged
  against the edits that reached the core before it. A tab edit the page takes while the report
  waits reaches the page after the change it reported, and the page syncs it over that change, so
  the report is stale too; a removal is not, since the page drops an edit of a script it no longer
  has. A report without a revision (an older page) counts as a change, as
  before. IntelliJ's page reports Kotlin's revision, but the core counts no page edits and writes
  no tab edit there, so only the changes the tab showed raise the revision its reports are judged
  against. Costs: a page that boots after a park or a tear-down reports nothing of the scripts it
  boots on, so an outside revert made meanwhile to a script the tab once had stays out of the tab
  and the next keystroke writes over it, as before; a tab edit posted while the page imports an
  outside change of the same script is reported back as that change and replaced in the tab,
  though the page syncs it. A keystroke posted to a shown page between its import of a peer's
  text and the core's merge of its earlier sync syncs on the peer's text and wins over that merge
  ([Crossing edits](crossing-edits.md#decision), over the page's own edits).
- **Rejected:** falling back to the document undo when the own stack is empty (the core cannot
  tell for sure whose change is on top), and a history kept in the core, also to restore it on a
  reopen (#3089, #3090: about 2,500 lines of timing-sensitive code for a rare path). Parking
  every hidden page, or the least recent ones: parking follows import cost, since a small page's
  import costs little and keeping it keeps its history.

DMN and Form keep the document undo and are not retained for now, though DMN is in the collaboration
scope; deferred under [#3100](https://github.com/Miragon/bpmn-modeler/issues/3100), since dmn-js
keeps one stack per view and clears it on a view switch. Costs: Ctrl+Z can take back a co-writer's
change ([#3073](https://github.com/Miragon/bpmn-modeler/issues/3073)), undo reaches back only to the
last outside change or rebuild, and an undo to the saved text leaves the tab dirty.

## Consequences and enforcement

Undo is held by `undoHistoryReset.spec.ts`, the kernel's `undoAcrossPatch.spec.ts`,
`undoAcrossPatch.browser.spec.ts`, `undoAcrossPatchPool.browser.spec.ts` and
`structuralHistory.browser.spec.ts` (the steps a patch keeps), `closedEditorHistories.spec.ts`, `undoKeyGuard.spec.ts`, `textUndoKeyGuard.spec.ts`, the two views' `textUndo.browser.spec.ts`,
`undoAfterOutsideChange.browser.spec.ts`, `editorHistoryRoute.spec.ts`,
`EditorHistoryController.spec.ts`, the manifest contract, the desktop app's
`bpmn-undo-redo-handler.spec.ts` and the `bpmn-editor` VS Code smoke suite, which runs Edit > Undo
and the palette's Undo. The hidden cadence is held by `importThrottle.spec.ts`,
`pageVisibility.spec.ts`, `owedPosts.spec.ts` and the hidden-page cases of
`peerChangeStream.browser.spec.ts` and `peerChangeScript.browser.spec.ts`; the parking by
`pageImports.spec.ts`, `HiddenPageParking.spec.ts`, the store's and `VsCodeEditorHandle`'s specs,
the edits it holds back by `ElementIdReviewService`'s and `ScriptTargetResolver`'s specs, a page
behind the core by `scriptAgreement.spec.ts`, the rewrite outcomes of `BpmnModelerService.spec.ts`
and the parked-page cases of `BpmnEditorFeature.spec.ts`, and the `hidden-diagram` VS Code smoke
suite; the hidden import in Theia by the desktop app's smoke test;
the owed posts by their domain specs, the store's, the services' and the contract specs, and the
composition specs that pin which editors retain.

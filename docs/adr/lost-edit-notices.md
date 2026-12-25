# Telling the user about a lost edit

- Status: accepted
- Last reviewed: 2026-12-25

## Context

A page edit can still be dropped: a host that does not merge crossing edits answers it stale, a
write is refused, or an import of an outside change ends input the page held. The user must hear
of an edit that vanished, once per burst and not once per edit. How edits are sent and merged is in
[Webview protocol and sync](webview-protocol-and-sync.md#document-sync-and-flush) and
[Crossing edits](crossing-edits.md).

## Decision

The write port answers `applied`, `unchanged`, `refused` or `stale`, and `unchanged` only when the
document holds the written text afterwards: the bridge reads IntelliJ's "accepted, not changed"
as `refused` unless its mirror holds the text, because IntelliJ answers so for a disposed project
too. `stale` comes from the core when it knows a newer revision before the write or by the time the host refuses it, and from IntelliJ, which
counts an outside change before its debounce tells the core (the reply's `staleRevision`), so one
loss reads the same on both hosts. A modeler service's sync adds `failed` (the write threw, and the
service showed its error). The core no longer drops a stale sync before
its handler; the handler answers it, so one place sees every outcome.

`DroppedEditNotices` (`modeler-core`, `editorSession`) is the one channel. A stale or refused sync,
a stale or refused save-flush write and an export the page marks `documentSyncFailed` each log a
line and report a drop. Nothing is reported for an `applied` or `unchanged` write, a write whose
text the document holds anyway (line endings aside), a `failed` one, or an outcome that lands after
its session closed or was replaced (the close or reload flush owns that edit). Reporting never
awaits the notice and never throws: it runs inside the editor's sync queue.

- **One warning per editor and window.** The first drop opens a fixed 1 s window; every drop in it
  joins one `ActionNotice` with a Show Log action, so each notice shows within 1 s of its first
  drop. A quiet-gap window was rejected: drops 250 ms apart never close a 250 ms gap, and drops
  just under it split a burst in two.
- **An open notice covers later drops for 30 s.** No window folds every burst within a second
  (a burst may straddle two windows), and on a host that does not merge a typing peer drops most
  local edits, which would raise a notice about every second. Drops it covers are logged, and
  Show Log lists them. The 30 s cap
  keeps a warning left in VS Code's notification centre, whose promise stays pending, from hiding
  later drops for good. The value is a judgment, not measured. IntelliJ caps it the same way: it
  answers only when the user picks the action or clears the notice from the Notifications tool
  window, where a hidden balloon stays, so identical warnings can gather there, one per 30 s of drops.
- **Surface.** A warning notification, per the UX table: the user cannot ignore an edit that
  vanished, the status bar auto-hides and is not for acknowledgement, and nothing blocks the
  workflow, so not an error. The text is built in the core and names the file and the reason, but
  no count, because one edit can be dropped twice (its sync and its save flush); a stale revision
  never names a peer, because the user's own text editor, an undo, format-on-save or Git cause one
  as often. IntelliJ's Show Log opens `idea.log` at its end, where the bridge's log lines go.
- **The page's own losses.** The BPMN page reports a label being typed, panel input or a held drag
  that an import of an outside change replaced or a failed re-import ended, and a command the
  kernel stopped because it threw, on its `LogWarningCommand` with a `lostEdit` field (kind,
  reason, element id and name, dropped text), as a failed export marks its `LogErrorCommand`. One
  message carries both, so the line is logged once, by the page, and no host reads log text; a new
  command was rejected because it is two messages for one event and a route in every host's table.
  The loss has one home that the kernel's report extends and the protocol carries (`PageEditLoss`
  in `@miragon/bpmn-modeler-types`); it pairs a stopped command only with `commandFailed` and an
  edit the read-only canvas refused (`refusedEdit`) only with `documentUnreadable`, so the core's
  reader refuses a pair whose notice would contradict itself.
  The kernel names the element as the user saw it, before the import, else after it. The core maps
  an outside change to `staleRevision`, so a page loss and a host stale drop in one window read as
  one cause, and adds `importFailed` and `commandFailed`. One drop names its element (its name,
  else its id) and the text, clipped to 40 characters; several name up to three elements. A
  stopped command reads "An edit", not "your": the page's own alignment, add-ons and templates run
  commands through the same stack. A surface build's lost edits are held with its warnings until
  the build is kept, so a plugin build the page discards raises no notice
  ([add-ons](bpmn-plugins.md#ownership)). Only `BpmnEditorFeature` routes the field; a DMN or template
  page that starts setting it needs its feature to route `pageEditLossHandler` too. "Within 1 s"
  counts from when the kernel decides the loss: a panel loss settles up to about 1 s after its
  import, once the panel drew the field again.

A script-tab edit the core did not write ([BPMN editor undo](bpmn-editor-undo.md)) is a drop
that names its element, of one of two causes: `scriptRefused` over a script changed outside, whose
notice says the tab now shows the file's script, and `scriptUnwritten` for a write that failed or
had no page and no writer, whose notice says the tab still shows the edit. The tab's writer logs
why.

A sync the core merged but for a part ([Merging crossing edits per
element](element-level-merge.md#dropping-only-the-part-that-clashes)) reports a drop for that part:
the notice names only its elements, and the log line adds that the rest was merged.

Costs: a host drop names elements only for a refused merge or a script edit. IntelliJ forwards a page sync made
before an outside change instead of dropping it in Kotlin, so it shows the same notice
([IntelliJ bridge](intellij-bridge.md#document-causation-and-session-identity));
a sync without a revision, which no shipped page sends, is still dropped silently, and so is a page
sync while the bridge is down, unless a reliable frame waits ahead of it in Kotlin's outbound queue,
or when that queue is full.
Orca's documents have no
revisions and its host plumbing owns the document, so it shows none, and none for the page's
losses either, though its BPMN canvas re-imports through the same carry and watching an agent write
is where a loss while typing is most likely: it would need an in-frame notice widget, a fold of its
own or a dependency on the core's pure entry, and its own silent export drops would belong in the
same notice ([#3035](https://github.com/Miragon/bpmn-modeler/issues/3035)). Its read-only canvas
says why in the banner alone: an edit it refuses is not reported. A drop seen by
both the page and the host folds into one notice only within one window. A page loss that an open
notice covers is named only in the log. No host text goes through `newDiagram` any more: an emptied
document locks the canvas, which ends held input and reports it as `importFailed`.

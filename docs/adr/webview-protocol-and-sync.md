# Webview protocol and sync

- Status: accepted
- Last reviewed: 2026-12-15

## Context

Every editor runs as a webview (or, on Orca, a frame) that talks to a host over a private protocol, shows a document it does
not own and ships as a bundle the host serves under a content security policy. This topic records the host/webview seam; the
core/host seam (ports, core-built text, features built once) is in
[Architecture and hosts](architecture-and-hosts.md#host-integrations) and the IntelliJ transport in the
[bridge](intellij-bridge.md).

## Contents

- [Protocol](#protocol)
- [Document sync and flush](#document-sync-and-flush)
- [Telling the user about a lost edit](#telling-the-user-about-a-lost-edit)
- [Bundle and CSP](#bundle-and-csp)

## Decision

### Protocol

The Query/Command protocol is private and can change across all
in-repo hosts in one change; the public contract is the factory/handle API.

- Each message class fixes its `type` as a string literal and `libs/shared` derives
  `ProtocolQuery`, `ProtocolCommand` and `MessageOfType<"X">`, so switches narrow instead
  of cast. Inbound messages stay untrusted JSON, narrowed once (`asProtocolMessage`), with
  unknown types ignored. Handler tables use a mapped type needing an entry per type; a spec
  checks that spread groups do not name the same type, which TypeScript does not.
- The commands a webview may post are closed lists per surface, registered in
  `WEBVIEW_SURFACE_COMMAND_TYPES` ([source](../../libs/shared/src/surfaces/domain/webviewSurfaces.ts)).
  A page narrows its host channel to its list, so it cannot post another surface's command
  or a query; a protocol command on no surface fails a spec (an unposted command is
  deleted, not kept routed). The
  [webview command scan](../../tools/repo-checks/src/webviewCommands.spec.ts) type-checks
  every workspace program that constructs `HostApiImpl` (the one class that calls
  `acquireVsCodeApi()`), so a webview counts whatever its directory is called, and fails on
  a `Command` construction whose type is not a literal or is on no surface. It misses a
  message posted without a construction and a webview that never constructs `HostApiImpl`;
  such a webview drops out without a sign, and the spec fails only when no webview is left.
- A diff pane posts through its own list. The BPMN pane's is the handshake plus
  `BPMN_DIFF_PANE_COMMAND_TYPES`: the pane list and the element XML diff's two commands, where an empty element id, `NO_DIFF_SELECTION` beside `SHOW_ALL_CURSOR`, means no single selection
  ([element XML diff](element-xml-diff.md)). The DMN pane's list spreads the commands every diff pane posts and adds its own, and
  it has no handshake: its bootstrap creates its modeler before the file arrives, so VS Code
  names the page a diff pane in its HTML (`<body data-surface="dmnDiffPane">`) and the page
  loads the diff bootstrap instead of the editor. The bridge registers the surface as
  absent, because IntelliJ opens no DMN diff ([DMN diff](diff.md#dmn-diff)).
- The add-ons view is a surface like the others; its protocol is in
  [Add-ons](add-ons.md#page-protocol-and-reveals).
- Each host keeps one coverage spec over every surface (`HostSurfaceCoverage`): per command
  `HANDLED`, `ignored(reason)`, or `absent(reason)` for a surface the host does not offer.
  A new surface or command fails to compile until every host's table names it. A router
  dispatches an unrouted type as a no-op but records deliberate drops (`ignore(type,
  reason)`) so `routeOf` tells a drop from a missing route.
- Commands and queries are not correlated: a request is a command and the answer a later
  pushed query. A port that answers while several requests can be in flight carries a
  request id the host echoes, and hosts answer an awaited request even when they cannot
  serve it. BPMN and DMN webviews bound every awaited answer (`HOST_REPLY_TIMEOUT_MS`)
  because IntelliJ's best-effort frames can lose a request or answer; only the initial file
  request waits unbounded, since a cold first open can outlast any backstop.
- A host that consumes a keystroke before the page sees it asks through a page hook.
  IntelliJ's global `$Undo` and `$Redo` take Ctrl+Z and Ctrl+Y, so its host calls
  `window.__modelerTriggerEditorAction`, which every editor page installs over its own
  command stack with `installHostEditorActions` (`libs/editor-chrome`). A text-editing surface
  keeps the browser's text undo unless the page says its modeler undoes that surface for
  itself, as dmn-js does in a table cell and a literal expression: the hook mirrors what
  the real keystroke would have done. One exception: a BPMN properties panel field keeps the
  text undo in IntelliJ, though its real key undoes the diagram. A new editor page that skips
  the hook has no undo in IntelliJ.
  The BPMN page keeps VS Code's undo chords itself ([BPMN editor undo](bpmn-editor-undo.md)).

### Document sync and flush

BPMN, DMN and Form editors share one core module,
`EditorDocumentSync` (own-write echo suppression, revision-checked syncs, one
snapshot-checked initialization of an empty file); a webview reload cannot race it and a
host edit at a newer revision supersedes it whichever host owns the revision. Only a file
that is empty while its editor session has seen no model but its own initialization is
initialized (the BPMN engine pick, the DMN and Form blank model), so undoing that
initialization initializes the file again. Once the session has seen another model, an empty
document is an outside change (a peer, a text editor beside) or the user's own undo past
their first edit, which neither the core nor the page needs to tell apart: the core writes
nothing and asks nothing, because a blank model would overwrite a peer's change for everyone.
BPMN posts the blank text at its revision, and the page shows it read-only
([An emptied document](#an-emptied-document)). DMN and Form still post nothing: the page keeps
its last model editable, each edit is answered `stale` with the lost-edit notice, and a page
rebuilt meanwhile stays blank. The DMN page skips a blank import and marks its revision
imported, so posting it would write the last model into the emptied document; DMN has no lock
yet, deferred under [#3100](https://github.com/Miragon/bpmn-modeler/issues/3100). Each modeler
service adds only its document type and one `DocumentRenderParticipant` re-renders on a
host change. The BPMN and DMN webviews and the element-template editor share
`WebviewDocumentSync` (`libs/editor-chrome`), one rule with no per-editor switch. Form keeps its
own: its export is synchronous, so no export crosses a push, and the page stays inert while a
text imports, so no edit waits on an import; it imports every push in order. Orca keeps its own
too: its document takes a change without a revision, so no host can judge a crossing edit and the
page drops an export a newer import overtook. Under live sync a peer's
change is a host push, and the former 300 ms sync and 100 ms import debounces lost a local
edit to it (85 % of the losses measured on
[#2008](https://github.com/Miragon/bpmn-modeler/issues/2008#issuecomment-7539087390)), so:

- **An edit is sent with its change.** The export runs in a microtask of the task whose change
  triggered it, so a push, which arrives in a task of its own, never finds an edit waiting.
  Changes of one task share an export, but a burst of key presses exports once per press
  ([#1677](https://github.com/Miragon/bpmn-modeler/issues/1677) has the cost); the DMN webview
  exports once per edit, and the template editor sends its text once per keystroke.
- **A host text is imported in the task its message arrives in**, one full import per change.
- **A stream of pushes is throttled.** The first push of a quiet period imports at once; the next
  import starts no sooner than `max(300 ms, the last import's duration)` after the last one
  ended, with the newest text. 300 ms folds a typing peer's pushes, about 200 ms apart, and stays
  under designIQ's own 350 ms import debounce plus import; the duration term leaves a large model's
  page at least as long without an import as the last one took (work after an import, such as a
  lint pass, is not counted). The first document opens no window.
- **Cost.** An edit made while a throttled import waits is sent at the revision the page shows, and
  an export a push overtook at the revision it was made against: both cross the push. On VS Code and
  the standalone app the core merges a BPMN one by line in the editor queue, against the last text
  of its revision, and the document's change wins a clash ([Crossing edits](crossing-edits.md)).
  IntelliJ, DMN and Form drop them as stale, the import replaces the edit on the canvas, and the
  user gets the notice of [Telling the user about a lost edit](#telling-the-user-about-a-lost-edit).
  While a peer types, most local edits cross a waiting text. A save during a stream that never
  pauses keeps the host's document (`host-updated`).
- **Revision text history.** The core keeps, per editor session, the last text of each of its last
  16 revisions (at most 8 Mi characters), so the merge finds the text a stale edit was made on. A
  page syncs at the revision it last imported and reports each import: `WebviewDocumentSync` posts
  `DocumentImportedCommand` once any sync exported before the import went out, and the core runs it
  in the editor queue behind the syncs before it. Past the limits the core keeps the newest revision
  and the newest one the page reported or synced at, however many follow while the page is hidden.
  Each revision sent since is kept before any other until reported, but within the limits, oldest
  first: a page that never reports (Form, whose edits are not merged; a crashed page) holds no more.
  Guessing it (the first sent, then the last synced at) dropped the edit of a page that imported a
  revision without syncing there. Cost: one message per import; IntelliJ's template preview and the
  browser previews ignore it. A revision's text is the core's read, then each page sync, save flush
  or empty-file initialization the document holds at that revision, and the text of each merge
  attempt. Echoes, writes answered `stale` or `refused` and `latestDocumentSync` (it holds refused
  syncs too) never enter. A core write while the page may still show the text before it (IntelliJ's
  BPMN engine version write, the Form engine write) closes the revision, as an edit there may be
  made on the older text. Where the core counts the revisions, the BPMN engine version write instead
  migrates the current text in the editor queue and advances the revision after it, so an edit made
  on either text is merged. Cost: one entry while editing alone, about 4.3 MiB (500 nodes) or 7.6
  MiB (2000) per editor after outside changes, and a page far behind keeps one text more.

Before a document is persisted, `PendingEditsFlush` asks the webview for edits not yet in the
document (panel input in its debounce, a sync a running import holds back) and writes them through
the modeler service for the file type. VS Code runs it on every save and both deploys of the open
diagram run it on both hosts. Input waiting in an editor's debounce counts, so BPMN/DMN panels and
form-js inputs use the flushable debounce from `modeler-types` (`createFlushableDebounceInput`); a
BPMN mode switch that rebuilds the surface applies it before export, and so does the BPMN language
refresh, which re-imports the page's own export: an import drops BPMN panel input instead ([Input
across a re-import](editing-across-reimport.md#input-across-a-re-import)). Where the platform owns
the save, the host flushes itself.

Every host reads a page's flush reply, and decides what to write from it, with one table:
`parseFlushReply` and `decideFlushWrite` in `libs/shared` (`documentFlush.ts`), whose rows are
`documentFlushReply.cases.json`. The Theia frontend keeps a copy, because that package's build
imports no workspace package; its spec runs the rows and pins the copy's types to the shared
ones. IntelliJ's Kotlin twin runs the rows too. The hosts differ only in what they observe and
how they act on the decision.

- A reply the host cannot read gets the cautious reading: an unknown status, a status that is
  not text and a `flushed` reply without content read as `unavailable`, so a page newer than its
  host is not trusted to have flushed.
- A `flushed` reply writes the export. After a failed sync the write is refused; the page marks
  a failed sync with a field on its log command, so no host reads log text.
- A `clean` reply to a destructive flush keeps the host document: the page answers `clean` only
  when unedited since its last host import. Otherwise the host writes the sync it observed
  during the flush, unless the reply's revision is newer than the sync's: the page has then
  imported an outside change newer than the document its sync was made against.
- On `unavailable` the core writes nothing and answers `unavailable`, so a save proceeds
  best-effort and a destructive caller refuses.

Platform-owned saves:

- *IntelliJ* announces a save with `beforeAllDocumentsSaving` on the EDT before it reads unsaved
  Documents, and the core's flush would end in a `document/write` that waits for that EDT. The
  Kotlin host therefore asks every open page for a non-destructive flush, waits at most 250 ms for a
  project's replies and writes each export whose revision still matches into its Document. It
  numbers flushes down from -1 and the core up from 1: the page answers both on one channel and
  every reply also reaches the core, so neither may take the other's reply or release its lock.
  Accepted residuals: a sync posted before the host asked, whose core write has not reached the EDT,
  lands after the save; a save of one Document (`saveDocument`) does not flush.
- *Standalone (Theia)* flushes the page into Theia's text model itself, past the core, with a
  non-destructive flush, before shutdown or before a diagram moves into or out of a secondary
  window, which reloads the webview. It proceeds on `unavailable`: it saw no sync to recover,
  and refusing would block the shutdown for a page that could not flush. Accepted residual: a
  `flushed` export racing a host update on its way to the page is written without a revision
  check; only a flush through the core's `PendingEditsFlush` would close that.

### A document the page cannot read

A host text the BPMN editor rejects (a peer's half-typed XML, conflict markers, a text without a
diagram) makes the canvas read-only until the next text it can read, the last good one included.
Only a rejection of the text enters this state (`code: "unreadableText"`), so a failure of the
editor itself never locks. The page's revision stays at the last import. `ReadOnlyCanvas` locks
every surface the page builds while unreadable, before it loads, through the kernel's
`editingLock` ([Editing across a re-import](editing-across-reimport.md#the-editing-lock)).
A flush answers `host-updated` meanwhile, so no host writes the page's export over the text.

- **The banner.** A status box on the canvas (`mountReadOnlyBanner`), below the search pad, says
  why. It shows 800 ms after the rejection, or at once when an edit is refused, and
  goes at once with the next readable text, so a typing peer does not make it flicker (design
  guide §13.5). Its `role="alert"` node is inserted once per episode; a polite region that exists
  from mount announces the return, only after the banner showed. The kernel's import guard keeps
  the last diagram ([Editing across a re-import](editing-across-reimport.md#the-import-guard)).
- **No notice on entry.** A peer's typing yields a stream of rejected texts, and the banner
  already says it. Only what the user loses is reported: panel input or a drag the lock ends
  (`importFailed`), the first edit each surface's lock refuses and every refused label commit,
  with its text (`refusedEdit`). A mode switch builds a new
  surface with a new lock, so its first refused edit is reported again.
- **An engine only from a readable text.** The webview and Orca switch engines only for a text the
  live editor accepts (`engineSwitchFor`, `isReadableBy`); any other is imported and rejected. A
  blank text is never readable, so a tagged page keeps its surface for it.

Rejected: keeping refused edits to apply to the next valid text, which rebases them on a text the
page never showed; writing the editor's text over the peer's, which destroys the peer's work.
Costs: typing in an open script tab is refused too, and the next readable import writes the
document's script back into the tab over what was typed (`ScriptSourceWatcher`). Orca locks its
canvas and shows the same banner from its own `syncDocument`. DMN blanks its canvas on a rejected
text (dmn-js clears its view before it parses) and has no lock; the template editor never rejects.

#### An emptied document

A blank host text is a second `UnreadableCause`, `emptyDocument`, with its own banner text and the
same lock, flush answer, loss reports and return, on every host
([#3013](https://github.com/Miragon/bpmn-modeler/issues/3013)). A live page keeps its last diagram
locked; a page built while empty shows an empty canvas, locked. A cause change within one episode
replaces the banner's text in place. One lock reason serves both causes, since a second one would
widen every `PageEditLoss` reader; so the lost-edit notice says the content cannot be read.

- **The host tells a new file from an emptied one.** The core sets up a new file before it posts
  anything, so the page never opens a blank text as a new diagram. Blank is a new file until the
  editor session (open to close, across page rebuilds) has displayed a model other than its own
  initialization (`DocumentReadHistory`). Orca has no picker and writes nothing of its own: a blank
  text opens a new diagram only in an editable BPMN tab that has seen no text, readable or not, and
  no edit (`TabTextHistory`), as the core counts any text it has read.
- Rejected: drawing a blank, editable diagram, as Orca did. In a shared room an empty text is mostly
  a peer replacing the text in two steps, and an edit in between would write a model into it.
- Costs: a page built while empty reloads once for a tagged text. An emptied document offers no
  new model; the user reopens the editor. A new session on an emptied document (a reopened editor,
  an IntelliJ bridge restart, an Orca tab opened mid-replace) or one emptied before its first
  display counts as a new file, and the first pick or edit writes a model into the room.

### Telling the user about a lost edit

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

Costs: a host drop names elements only for a refused merge. IntelliJ forwards a page sync made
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

### Bundle and CSP

The BPMN webview ships one `index.js`, one `index.css` (CSS code splitting is off because host
shells link a single stylesheet) and lazy `chunks/**` relative to the entry (`base: "./"`), so every
host serves the whole directory. The DMN and add-ons bundles build the same way, because IntelliJ's
one loopback server serves each below its own prefix (`/dmn/`, `/add-ons/`, and `/deployment/`): a
root-absolute URL, a font or a lazy chunk, would resolve in the BPMN bundle and fail. The deployment
bundle is one script and one stylesheet, with nothing to resolve.

A webview page's first load and each of its dynamic imports fetch at most ten files at once
(`WEBVIEW_FILES_AT_ONCE`, which the merge-view smoke test checks too); `webviewImportBudget`
(`vite.shared.ts`) fails the build above that, counting an import that several chains reach from the
one that loaded the least of it, and two chunk groups put the small helpers and the parsers every
surface loads into one chunk each. VS Code 1.130 and later serves at most 32 resource loads at a
time for all webviews of one view type, and a webview closed while it loads keeps its loads' slots
until a 30 s timeout. The merge view's two panes fetched 16 files each, so closing one while it
loaded left the next BPMN webview blank for 30 s
([#2535](https://github.com/Miragon/bpmn-modeler/issues/2535)). Ten leaves room for both panes and
an editor. Cost: about 20 KB more in the first load, a group to extend when a surface grows past the
limit, and webviews closed one after another while they load can still use up the slots until VS
Code frees them ([microsoft/vscode#349058](https://github.com/microsoft/vscode/issues/349058)).

A build that does not define `process.env.NODE_ENV` as `development`, the fact the preview's gate
reads, drops the browser preview host, and `noFixturesInProductionBundle` (`vite.shared.ts`) fails
it when a chunk still renders code of a `__fixtures__` module: tree-shaking kept fixture values
built at module level ([#2604](https://github.com/Miragon/bpmn-modeler/issues/2604)). Cost: preview
data lives in `__fixtures__` and builds its values inside functions.

Every webview a host embeds spreads both guards from `webviewBuildGuards` (`vite.shared.ts`)
into its plugins, and `tools/repo-checks` requires that of each app whose build writes
`dist/webview-staging`, so a guard cannot reach one webview and miss its sibling. Cost: a
webview that needs one guard and not the other has to say so in `vite.shared.ts`.

Every BPMN, DMN, form, deployment and add-ons shell sends a CSP with `default-src 'none'`, so
injected markup cannot run script with the host message channel; each allows only what its
bundle needs:

- `script-src`: the entry by nonce in VS Code, `'self'` in IntelliJ; VS Code BPMN/DMN shells also
  list `webview.cspSource` because modulepreload links carry no nonce. No `'unsafe-eval'`.
- `style-src 'unsafe-inline'` in every editor and deployment shell: diagram-js, the properties
  panel and CodeMirror set style attributes and inject `<style>` without a nonce. The add-ons
  shells have only their linked stylesheet and allow `style-src` and `font-src` from the bundle
  alone; the bundle writes no style attribute or `<style>` element.
- `img-src` allows `data:`, and `https:` for BPMN (element-template icons may be remote);
  BPMN and DMN have no `connect-src`. The form shell adds what form-js components load;
  the deployment shells allow only script and styles, and the add-ons shells no images.
- `base-uri` and `form-action` are `'none'` everywhere (`default-src` does not cover them).

VS Code and the standalone app set the policy as a `<meta>` tag (Theia injects unnonced
scripts ahead of it) and limit `localResourceRoots` to each bundle directory; IntelliJ sends
a response header and allows its inline `acquireVsCodeApi` shim by SHA-256. Each host builds
its policies in one place (`webviewContentSecurityPolicy.ts`,
`WebviewContentSecurityPolicy.kt`): shared directives are written once and a shell lists
only what it adds, so a shell cannot drop or reopen `base-uri` or `form-action`. Anything
that loads user-supplied code must widen these policies on purpose, not rely on a gap.

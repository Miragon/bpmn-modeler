# Webview protocol and sync

- Status: accepted
- Last reviewed: 2026-12-27

## Context

Every editor runs as a webview (or, on Orca, a frame) that talks to a host over a private protocol, shows a document it does
not own and ships as a bundle the host serves under a content security policy. This topic records the host/webview seam; the
core/host seam (ports, core-built text, features built once) is in
[Architecture and hosts](architecture-and-hosts.md#host-integrations) and the IntelliJ transport in the
[bridge](intellij-bridge.md).

## Contents

- [Protocol](#protocol)
- [Document sync and flush](#document-sync-and-flush)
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
  every workspace program that constructs `HostApiImpl` (the one webview class that calls
  `acquireVsCodeApi()`), so a webview counts whatever its directory is called, and fails on
  a `Command` construction whose type is not a literal or is on no surface. It misses a
  message posted without a construction and a webview that never constructs `HostApiImpl`;
  such a webview drops out without a sign, and the spec fails only when no webview is left.
  VS Code's blank parked BPMN page is one: its inline script posts only a flush reply, built
  from `DocumentFlushedCommand` and `FlushDocumentQuery` so the compiler checks it instead.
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
  triggered it, so a push, which arrives in a task of its own, never finds an edit waiting. Nor
  does an import an edit makes due: it waits for a timer task, never the edit's own (a hidden
  page's waiting text, [BPMN editor undo](bpmn-editor-undo.md)).
  Changes of one task share an export, but a burst of key presses exports once per press
  ([#1677](https://github.com/Miragon/bpmn-modeler/issues/1677) has the cost); the DMN webview
  exports once per edit, and the template editor sends its text once per keystroke.
- **A host text is imported in the task its message arrives in**, one full import per change.
- **A stream of pushes is throttled.** The first push of a quiet period imports at once; the next
  import starts no sooner than `max(300 ms, the last import's duration)` after the last one
  ended, with the newest text. 300 ms folds a typing peer's pushes, about 200 ms apart, and stays
  under designIQ's own 350 ms import debounce plus import; the duration term leaves a large model's
  page at least as long without an import as the last one took (work after an import, such as a
  lint pass, is not counted). The first document opens no window. A page kept hidden reads from
  the post itself (`BpmnFileQuery.hidden`) that it waits `max(4 s, 6 × the last import)` instead;
  the post that shows it again imports what waits at once, and nothing when the page already holds
  that revision ([BPMN editor undo](bpmn-editor-undo.md)). The core sends only hidden or shown,
  never a window, so the numbers live in one place (`importWindowMs`, `libs/editor-chrome`).
- **A text that would take an edit off the canvas waits for the answer to it.** On a shown page of
  a host that answers every crossing sync (below), a text that lacks an edit still on the canvas
  waits until the host settled that edit's sync, at most `max(1 s, the last import)` from the first
  moment it was held. The merge replaces it, so the page imports once and the edit stays. The
  limit counts from the first edit and later ones do not move it, so constant typing starves no
  import. Past it the peer's text shows, and the merge that brings the edit back imports without a
  window, once per loss and only when it accounts for every sync: an older merge would take a
  later edit off again. Rejected: importing the merge at once instead of holding the peer's text,
  which shortens the gap but keeps it; a limit of 300 ms, which slower merges on a large model
  outlast. Costs: a peer's change that crosses an edit can show up to the limit later; an edit
  still flickers when its merge outlasts the limit, and the newest of a run of edits closer together
  than the round trip does so about once per limit, as every text lacks one of them. Held by
  `importThrottle.spec.ts`, `ownSyncs.spec.ts` and `crossingEditStaysShown.browser.spec.ts`; the
  crossing simulation reports both times.
- **A BPMN page reports each import** (`DocumentImportedCommand`: the revision and how long it
  took, the first document's too), so the core can park a hidden page whose imports are slow once
  it imported all it was sent ([BPMN editor undo](bpmn-editor-undo.md)). A park flushes the page
  destructively and takes only an answer that drained every edit (`drainedEveryEdit`): a page
  whose host text waits has sent its edits but not imported their merge, and may hold input typed
  during an import. The host then swaps
  the page for a blank one, whose one nonce'd script answers a `FlushDocumentQuery` `clean`:
  Theia's frontend flushes the iframe itself before a shutdown or a window move and waits. The
  core counts the blanked page as torn down until the page booted on show asks for its document.
  The script tabs read it too (a script report, below); hosts without a park or script tabs
  (Orca) ignore it. A page that patched its canvas instead of importing
  ([Patching the canvas](peer-change-patch.md#patching-the-canvas))
  says so (`patched`): the core counts the revision as imported but leaves the length out of the
  median, since a patch tells nothing of the full import the next change may need, and a heavy
  page that patched a few renames would stop being parked.
- **Cost.** An edit made while a throttled import waits is sent at the revision the page shows, and
  an export a push overtook at the revision it was made against: both cross the push. On VS Code and
  the standalone app the core merges a BPMN one by line in the editor queue, against the text the
  page made it on, and the document's change wins a clash ([Crossing edits](crossing-edits.md)).
  IntelliJ, DMN and Form drop them as stale, the import replaces the edit on the canvas, and the
  user gets the notice of [Telling the user about a lost edit](lost-edit-notices.md).
  While a peer types, most local edits cross a waiting text. A save while a text waits keeps the
  host's document (`host-updated`), on a hidden page up to the hidden window plus one import.
- **Base of an edit.** A BPMN page syncs at the revision it last imported and sends the text it
  imported with its first sync after the import and every save flush before it, which such an
  export is merged against ([Crossing edits](crossing-edits.md#base-of-a-page-edit)).
- **Every crossing sync is answered, and a text names the syncs behind it.** After a crossing the
  page gets the peer's text and then the merged one, and from the texts alone it cannot tell that
  the first was read before the core knew its edit. So a BPMN page names each sync
  (`SyncDocumentCommand.syncId`), and each text names the last sync the core was done with when it
  read that text (`BpmnFileQuery.settledSync`, read in one turn with the text).
  - *Settled, not contained.* A refused, failed or already held sync is settled too; naming only
    what the text holds would leave the page waiting after every refusal. So a sync whose revision
    the document has left is answered with the document even where the core wrote nothing. That
    answer goes only to the session that sent the sync, parks no hidden page, which would lose its
    undo history for a text it already has, and owes it no post once shown.
  - *`null` is not absent.* `null` says that the host merges and has settled none yet; absent, that
    it merges nothing and answers nothing (IntelliJ, Orca, the browser preview), so the page behaves
    as without the field.
  - *The id is `<page load>:<n>`*, which the core echoes and never reads. A bare number would let a
    sync the page before a reload left in the queue settle one of the new page.
  - *A flush carries none.* Its edits also go out as a sync, and the core does not see every reply,
    so an id on it could stay unsettled for ever.
  - *An answer adds no import.* From a host that sends the field, a post at the revision of the
    newest text the page took in only says which syncs that text accounts for (`repeatsText`): a
    text held for one of them need not wait on, one that was tried, also in vain, is not tried
    again, and a flush in flight does not count it as a host update. So on such a host a text of
    the core's own needs a new revision, or
    the page does not show it.
  - Cost: one more post, with the whole text, per crossing the core did not merge.
- **A script report carries its revision.** `UpdateScriptSourceCommand` carries the revision the
  page's model stood on when it saw the change: the one an import brings, read from inside that
  import, or the one it last imported for a canvas undo. The core ignores a report made on a text
  older than the newest one it knows holds the tab's script ([BPMN editor
  undo](bpmn-editor-undo.md)). The field is optional: a page that counts no revisions sends none,
  and its report counts as a change. Why a field rather than ordering: the page's sync of an edit
  and its report of an import made before it cross on the way, so only the revision tells which
  text the report describes. The browser preview answers it with no script editor.

Before a document is persisted, `PendingEditsFlush` asks the webview for edits not yet in the
document (panel input in its debounce, a sync a running import holds back) and writes them through
the modeler service for the file type. VS Code runs it on every save and both deploys of the open
diagram run it on both hosts. It first drains the BPMN editor's script tabs, so an edit in a
tab's pause reaches the page or the document before the page is asked
([BPMN editor undo](bpmn-editor-undo.md)). Whatever the page answers, it waits for the syncs the
page sent before: also a page that keeps the host's text may have sent an edit that still merges
in the editor queue ([Crossing edits](crossing-edits.md)). Before a page answers `host-updated`
it sends what it owes, typed panel input too, as a crossing sync, or a deploy would miss it and a
reload lose it. It does so only for a host whose texts name settled syncs; any other would drop
the sync as stale. Importing the waiting text first was rejected: the import counts against the
time the page has to answer. Gap: IntelliJ, DMN and Form still leave such input in its debounce
([#3313](https://github.com/Miragon/bpmn-modeler/issues/3313)). VS Code ignores a save listener
once it took over 1.5 s more than three times, so there a save waits 1.3 s at most. Cost: a
slower merge lands after the save and leaves the document unsaved.

Input waiting in an editor's debounce counts, so BPMN/DMN panels and
form-js inputs use the flushable debounce from `modeler-types` (`createFlushableDebounceInput`); a
BPMN mode switch that rebuilds the surface applies it before export, and so does the BPMN language
refresh, which re-imports the page's own export: an import drops BPMN panel input instead ([Input
across a re-import](editing-across-reimport.md#input-across-a-re-import)). The page posts a
flush's export only after a sync whose export started before it, so the host takes its exports in
the order they were made. Where the platform owns the save, the host flushes itself.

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
  and refusing would block the shutdown for a page that could not flush. Accepted residuals: a
  `flushed` export racing a host update on its way to the page is written without a revision
  check, and on `host-updated` it does not wait for a sync the core still merges; only a flush
  through the core's `PendingEditsFlush` would close both
  ([#2118](https://github.com/Miragon/bpmn-modeler/issues/2118)).

**A second editor of an open document takes its session over.** Every host keys a session by the
document URI, so a split or a second window replaces the first editor's session; keying by panel
was rejected, as every URI-keyed service would change. The first page hands its edits over before
that, flushed destructively so it takes none after. VS Code and the desktop app flush it through
`PendingEditsFlush` (`ReplacedEditorFlush`) before the new page loads, then close its tab and say
why. IntelliJ writes the export into the Document before it registers the second editor, as on a
close, and the first tab shows a notice instead of its locked page
([#3119](https://github.com/Miragon/bpmn-modeler/issues/3119)). Costs: the first editor's undo
history ends, a VS Code split keeps one tab, the second editor waits up to 500 ms for the first
page's answer (250 ms on IntelliJ's EDT) and off IntelliJ for its merges too, and a close and
reopen that overlap shows the notice too.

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

Every bundle a host renders, the webviews and the Orca editors, compiles its CSS for the oldest
host's Chromium (`HOST_CSS_TARGET`, `vite.shared.ts`): `chrome122`, the JCEF of IntelliJ since-build
251; the JS keeps `es2021`. Below Chrome 88 Lightning CSS writes a `:-webkit-any()` copy before every
`:is()` rule, which Chromium tries on every node of a ~100k-node canvas on each restyle; no host
needs one. `noPrefixedIsInCss` fails a build whose CSS carries one, and `hostCssTarget.spec.ts`
pins the constant to the since-build and every config to the constant. `packages/` keep their own
targets for npm consumers. Cost: a lower since-build or an older host Chromium lowers the constant.

Every webview a host embeds spreads the guards from `webviewBuildGuards` (`vite.shared.ts`)
into its plugins, and `tools/repo-checks` requires that of each app whose build writes
`dist/webview-staging`, so a guard cannot reach one webview and miss its sibling. Cost: a
webview that needs one guard and not the others has to say so in `vite.shared.ts`.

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

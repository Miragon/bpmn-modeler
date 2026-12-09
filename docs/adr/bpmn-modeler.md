# BPMN modeler

- Status: accepted
- Last reviewed: 2026-12-07

## Context

`@miragon/bpmn-modeler` is the shared browser composition for embedders and IDE
webviews. A separate embeddable implementation would duplicate the feature stack and
drift. The package needs a deliberate public API, surfaces suited to different
permissions and modeling tasks, and reliable lifecycle behavior.

Single-file bundlers inline reachable dynamic imports. Optional features and
engine-neutral surfaces therefore need separable module graphs; a runtime flag alone
cannot keep their dependencies out of a consumer's bundle. Common package boundaries
are in [Architecture and hosts](architecture-and-hosts.md#package-boundaries);
element-template authoring (preview, editor, marketplaces) is in
[Element templates](element-templates.md).

Related topics: [BPMN modeler kernel](bpmn-modeler-kernel.md) (`createSurface`, features and
plugins, the kernel DI names), [BPMN modeler features](bpmn-modeler-features.md) (properties panel,
themes and locale, form previews, transaction boundaries, formatting),
[BPMN linting](bpmn-linting.md), [Diff](diff.md), [BPMN plugins](bpmn-plugins.md) and
the [allowance](code-allowance.md) workspace code runs under.

## Contents

- [Public API and capabilities](#public-api-and-capabilities)
- [Surfaces and modes](#surfaces-and-modes)
- [Document identity and creation](#document-identity-and-creation)
- [Mode session and lifecycle](#mode-session-and-lifecycle)
- [Source layout](#source-layout)
- [Consequences and enforcement](#consequences-and-enforcement)

## Decision

### Public API and capabilities

The asynchronous `createModeler(container, options)` factory, its options, handle and typed
`on*` callbacks (no generic event bus) are the supported facade. `engine` is a required
construction option; changing engines needs a new instance. Inputs such as element templates
are data, not filesystem paths. `additionalModules` and `moddleExtensions` allow deliberate
customization. Clipboard defaults to native and accepts a host bridge or disabling; theme and
locale have defaults; linting is opt-in through the [injection contract](bpmn-linting.md#linting).

Navigation, code-link, scripting and definition search are capabilities enabled by supplying
ports; without a port their UI is absent. A notification callback cannot replace a capability
that must resolve a target or answer a query. Internal DI factories are composition details.

- **Subscriptions.** `onCommandStackChanged` and `onFormatted` are handle methods returning
  their unsubscribe (#1835). They deliver plain payloads and ignore the listener's return
  value, because a value returned to the event bus stops the event for later listeners; hosts
  therefore need no event names, which are unstable internals.
- **Reference availability.** `isReferenceAvailable` is synchronous because context-pad
  construction is; hosts with asynchronous discovery keep a cache and emit
  `onReferenceAvailabilityChanged`. Without the hooks, syntactically valid references are
  available.
- **QName references.** `calledElement` is a QName, so the modeler resolves a prefixed
  reference (`child:Process_Target`) to `{ id, namespace }` before the port. An unprefixed
  reference stays literal (the default namespace would break files that declare one); the IDE
  protocol carries the URI as `referenceNamespace`.
- **Definition search** is the first query port. The entry ignores answers to superseded
  queries, so implementations need not cancel. BPMN cannot reference another file's
  definitions, so a picked result is copied into the model (or an equal one reused) in one
  undoable command. `extractModelDefinitions(xml)` is exported so host-less consumers can index
  with the scanner the IDE hosts use; it is a tag scanner, not a moddle parse, because hosts
  index whole workspaces.
- **Hidden element templates.** `setHiddenElementTemplates(refs)` keeps templates out of *new*
  choices (the chooser, the append/create/replace menus, the default template applied after a
  create) without removing them. Loading and `get`/`getLatest`/`getAll` stay unfiltered because
  the properties panel reads applied templates and their update check through them, so an
  element that uses a hidden template keeps it. The default is narrowed by replacing
  `getDefault` on the instance, a narrow upstream reach that browser specs pin for both
  engines. It is its own method because filtering `setElementTemplates` would re-validate and
  re-report every rejection. Refs are `{ id, version? }`, the identity upstream indexes by;
  when the latest version of an id is hidden the id is not offered and no older version takes
  its place. Refs live on the facade, so they outlive a new template set.
- **Surface guards.** A host that holds any of the three surfaces narrows it with the two
  published guards, `isModelerSurface` and `isEditableSurface` (root and `/mode`), never with
  its own `"member" in handle` check. One guard per handle type keeps a capability from being
  checked through different members in different hosts. They import only types, so `/mode`
  stays free of surface code. [Kernel surfaces](bpmn-modeler-kernel.md#one-kernel) narrow otherwise.
- **Pending input.** `hasPendingInput()` and `flushPendingInput()` are public on both editable
  handles: the IDE webview's flush, the Orca plugin's save and a recreating mode switch use
  them to apply a typed value before they export.
- **Services.** `getService` has a typed overload for seven semver-covered services (`canvas`,
  `commandStack`, `elementRegistry`, `eventBus`, `modeling`, `overlays`, `selection`); other
  names are an unstable escape hatch. A raw instance would duplicate the API and expose more
  internals.

### Surfaces and modes

| Entry | Construction and contract |
| --- | --- |
| Root `createModeler` | Camunda 7/8 editor; live Design/Implement mode, default Implement |
| `/design` `createDesigner` | Editable engine-neutral bpmn-js Modeler with neutral panel, clipboard and optional navigation/definition search/lint |
| `/viewer` `createViewer` | NavigatedViewer with outline, optional readonly panel and optional navigation |
| `/mode` `createModeSession` | Surface-independent orchestration using consumer-supplied factories |

Designer and viewer handles are signature-compatible subsets of the modeler handle. The viewer
omits `modeling` and `commandStack` (resolving them throws) and its capability types expose
navigation only, because definition search edits the model. Neither surface imports the other.

**Live modes.** For an engine-tagged diagram, Design/Implement is a live `setMode` on the same
engine modeler, so its moddle, behaviors, command stack and DI graph stay intact: engine data
survives replace and copy-paste, and undo history survives. Routing that document through the
engine-neutral designer would lose extension data, runtime DI module replacement is unsupported,
and two synchronized documents would be a merge problem. Design hides engine-template popup and
chooser chrome but not token simulation; minimap and token simulation are engine-neutral chrome on
every surface, and focus and the view island are
[kernel defaults](bpmn-modeler-kernel.md#defaults-and-failure).

**The kernel owns the mode.** The modeler registers `surfaceMode` (features read `get()`; name and
type in `modeler-types`, which the panel's library can import). A real change fires
`surface.mode.changed` once. The panel and popup mode filters, `data-bpmn-mode`, in-page lint and
`onModeChanged` follow the event, so the facade calls none of them and a `set` that bypasses it
still reaches the host. Lint listens at 500 and the callback at 250, which keeps the facade's old
order: filter, attribute, lint, callback. Lint takes the initial mode from `lintTier.mode`; the
filter reads `propertiesPanelMode` only on a surface without `surfaceMode` (designer, viewer). The
first `data-bpmn-mode` is set on the surface roots once the instance is built and removed on
destroy, so a construction that throws after `diagram.init` leaves the roots clean. Costs: a listener that
returns a value stops the event before lint and the callback; `getService("surfaceMode")` is
reachable before the name is published; the filter's own `setMode`, called through `getService`,
no longer moves `getMode()`.

**`/design` purity.** `/design` stays free of Camunda moddles and behaviors, element templates,
transaction boundaries and engine settings. `favouriteBpmnElements` is a designer option with a
live setter that the modeler handle carries too, so a host updates either editable surface the
same way. The viewer has no engine, clipboard, lint or `locale` option; readonly is enforced by
the absence of editing services, not by an allowlist. Viewer and designer entries import no CSS
(consumers load `viewer.css` or `design.css`), preserving scoped themes without pulling the root
editor stylesheet through the shared CSS build.

**Engine features.** The root modeler builds `bpmn-js/lib/Modeler` on the kernel, and each engine
is a feature (`camunda7()`, `camunda8()`: upstream plugin modules, the engine's moddle extension,
panel option defaults, popup-menu annotation overrides, the new-diagram template). The engine
modules started from camunda-bpmn-js 5.36.0's composition, but the package no longer depends on
it: its Modeler classes added popup-menu providers across releases that the custom append menu
then had to disable, and its caret ranges overlap
most of our exact pins, so Yarn Berry consumers got a second bpmn-js and diagram-js nested under
it. Upstream options and features we do not use stay unwired (`disableAdjustOrigin`/`disableGrid`,
the upstream template chooser, the create/append group providers that would regroup the flat
entries our append menu reads, C8 external resources).

**Popup-menu annotations.** The descriptions and search keywords camunda-bpmn-js used to supply are
ours ([`popupMenuAnnotations/`](../../packages/bpmn-modeler/src/popupMenuAnnotations/)): an
engine-neutral base set (`/design` loads it as is) plus per-engine overrides only where semantics
differ (service-task wording), attached by one provider; keywords are spelled as i18n dictionary
keys because the translator looks keys up verbatim. A
[coverage test](../../packages/bpmn-modeler/src/composition/popupMenuAnnotations.coverage.browser.spec.ts)
requires every bpmn-js replace action and create option to have a description on all three
surfaces and every description and keyword a translation in every locale, so a bpmn-js bump that
adds an element fails until it is described. Copying upstream's implementation would have carried
C8-only wording into about 650 lines for what diagram-js entries already support.

**Loading.** The stack loads through a dynamic import inside the already asynchronous
construction, so the factory contract is unchanged; unknown engines are rejected before any import
and a handle destroyed while its stack loads allocates nothing. The IDE webview imports every
surface factory, the diff pane and `/lint` dynamically, so View and Design opens never parse the
Camunda stack, and starts the saved mode's chunk during the initial host round-trip.

### Document identity and creation

Opening or loading an untagged diagram never stamps an execution platform:
engine-neutral documents are valid and editable in Design. Package engine detection
reads the document marker; the host's `BpmnDocument.detectEngine` also keeps its
Camunda/Zeebe namespace fallback. Strict platform detection is reserved for operations
that require an engine, such as deployment, and the host's change-engine-version action
informs and no-ops on an untagged model.

View/Design/Implement is per-editor state, not XML metadata. The initial mode resolves
from saved editor state, then the host's `miragon.bpmnModeler.defaultMode` (default
Implement), then the available engine/factory default; an untagged model falls back to
Design and cannot enter Implement. Opening a document must not rewrite it to satisfy a
viewing preference.

A host may offer no mode switch: IntelliJ does not, because its users implement
processes and the switch was noise there (#2366). The host says so as a value
(`BpmnEditorHostExtensions.modeSwitch: false`, carried as `BpmnFileQuery.modeSwitch`);
the webview never detects its host. Without the switch the webview hands the package's
mode tabs only the landed mode, whose single-mode path shows no control but keeps the
`data-surface-mode` / `aria-busy` stamp, so "no control" has one spelling. It ignores
saved state and the host default, so a tagged model opens in Implement and an untagged
one in Design, again after an engine reload. A preset or remembered mode would
trap the user in it with no way out. Nothing in the editor assigns a platform, so an
untagged model cannot reach Implement with the switch either. The cost: no View on any
model, and no engine-neutral Design on a tagged one. IntelliJ therefore has no default
mode setting; VS Code keeps both. The rule lives in the webview's `modeEntry`.

Which client gets which features (decided 2026-12-01, #2366):

| Features | VS Code, Standalone | IntelliJ | Orca |
| --- | --- | --- | --- |
| Editing, lint, token simulation, layout, element IDs | yes | yes | yes |
| Modes | View, Design, Implement, with a switch | no switch: Implement on a tagged model, Design on an untagged one, no View | no switch: as IntelliJ, View for a read-only tab |
| Element templates, their icons, copy as image | yes | yes | no |
| Host capabilities: code links, inline scripting, model navigation, definition search | yes | yes | no |
| Add-on plugins, diff | yes | yes | no |

IntelliJ loads the same `apps/bpmn-webview` bundle as VS Code and is never split from it: one build
to test, and a feature IntelliJ drops would leave VS Code too (token simulation stays for that
reason). Orca composes its own lists (`createModelerFrom`, `createDesignerFrom`, `createViewerFrom`
over Orca's lists) only because its plugin sandbox gives the plugin no file or network access and
no clipboard permission; once Orca's plugin API allows it, Orca should load the shared webview too.

Explicit creation differs: engine-bound `newDiagram()` uses a package-owned template
with `modeler:executionPlatform`, `modeler:executionPlatformVersion` (`engineVersion`
verbatim, or the latest known for the engine) and `isExecutable="true"`. The version
registry lives in `modeler-types`. The template adds no exporter metadata, history TTL
or engine namespace declarations; those are host scaffold policy. Designer creation
stays neutral, and the host's new-file picker offers C7, C8 and neutral scaffolds
through `BpmnDocument.forNewModel` (neutral means `isExecutable="false"` without
engine metadata). Creating for a selected engine must produce XML that detects as that
engine after reopening. A dismissed picker writes nothing and the core sends
`NewModelEngineDismissedQuery`: the page waits for its first file without a time limit, so
without this message it would stay blank. Instead it offers to ask again by sending
`GetBpmnFileCommand`. The cost is one more protocol message, which every BPMN page handles.

### Mode session and lifecycle

`/mode` publishes the shared session and optional mode tabs. Consumers inject
View/Design/Implement factories and the entry imports no modeling stack. `servingSurfaces`, a
`Record<SurfaceMode, …>`, names the factory that builds each mode (on a tagged model Design runs on
the Implement modeler); available factories and the engine determine available modes. The modes are
tabs (`mountModeTabs`) in an element the host hands over; our hosts use the properties panel's
header and stamp `data-surface-mode` / `aria-busy` on the panel host that holds them. Since
2026-12-04 a collapsed panel shows no tabs and no key switches a mode: the switch sits where its
effect (the panel's groups) shows, and a user opens the panel (Shift+P) to change it. That replaces
the canvas chip, kept so a mode stayed reachable with the panel collapsed; `mountModeStrip` stays
deprecated for one minor. Tabs switch on click, Enter or Space, never on an arrow key, because a
switch may rebuild the surface, and take no Alt+digit shortcut, which VS Code and Theia on Linux bind
to their editor tabs. Portable mode types,
what each mode offers (`surfaceModeSupports`) and transition planning live in `modeler-types`.

**Transitions.** Tagged Design/Implement switches toggle live. A recreate transition applies the old
surface's pending panel input, captures view state, exports XML, delivers the old surface's pending
`onContentSaved` (the destroy would drop it and the new surface's import fires no change that saves
it again), awaits `beforeDestroy` (the host flush), destroys the old surface, builds and loads the new
one and restores plane, viewport and selection. The old surface's save stays ahead of any save from
the new one, and a `ModeSession.destroy()` that waits for the switch resolves only after it.
Recreation loses instance undo and simulation state.

The session also offers what every host would otherwise rebuild on each new surface:
`onContentChanged(listener)` reports each command stack change of whichever editable surface is
live, subscribed again on every recreate and fallback, and `flushPendingInput()` applies the live
surface's pending panel input. Both are silent on the viewer and after `destroy()`.

**Refresh after an import.** The template engine profile (both engines) and the
transaction-boundary marks (C7) are refreshed by `import.done` listeners in their own modules at
250 and 300, below every default listener and bpmn-js-bpmnlint's 500, where the facade's code after
the awaited import ran. The two are independent, so their order does not matter. They return on
`event.error`: bpmn-js fires `import.done` for a failed import too. The facade hands the marks'
setting to the C7 module again on each `init()`. Costs: a higher-priority listener that returns a
value skips both refreshes, and a refresh that throws now makes bpmn-js fire `import.done` again
with the error and reject the import.

**Re-import.** A re-import on the same instance, after a text editor, Git or an agent changed the
file, goes through `reloadDiagram(xml)`, which all three handles declare. `SurfaceView.keepAcross`
is the one home of the rule: it captures plane, viewbox and selection, loads, and applies them
again, also when the import throws after it reset the canvas. Before the first load it keeps
nothing, so the initial fit runs. The IDE webview and the Orca plugin call it instead of capturing
the view themselves.

**Input across a re-import.** One kernel seam, `ImportCarry`, takes the user's input out of the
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
import. Properties-panel input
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

**Gestures across a re-import.** The import replaces every element, and diagram-js ends a drag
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

**Label editor across a re-import.** Selection's reset at the clear makes bpmn-js complete an open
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

**A command that throws.** diagram-js's `CommandStack` empties its current execution only when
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

**Failure and teardown.** A session owns at most one live surface. A failed preparation keeps the old
surface; a failed construction or load disposes the candidate before trying a fallback; if that also
fails both errors are reported and no live surface is kept until the next request rebuilds. Busy
sessions drop concurrent switch requests. `ModeSession.destroy(): Promise<void>` is terminal and
idempotent: it awaits an in-flight transition, idle destruction tears down synchronously before the
first await, and later requests and theme changes no-op. Callers that need completed teardown must
await it.

**Surface lifecycle.** Surfaces compose lifecycle primitives instead of inheriting a base class
(`DisposableStore`, `MutableDisposable`, `subscribe` from `modeler-types`, so the restricted `/mode`
graph can reuse them; `initOrTeardown` disposes partial construction on failure). Every surface arms
one shared initial-viewport policy on every import: it fits once the container has a size, and an
explicit `setViewport`/`applyViewState` or `centerOnElement` settles it, so the delayed fit never
overwrites restored state and hosts need no initial fit of their own. After `destroy()` every surface
throws `NoModelerError` from each member that reaches the diagram or its services, host pushes
included; `setTheme` is the one exception. Host pushes for an optional capability (lint, code-link
status, open script editors) no-op only when the surface was built without that capability, never
because it was destroyed, so a use-after-destroy bug stays visible and hosts whose pushes can race
teardown catch the error. The modeler, designer and viewer facades delegate shared plumbing to
the kernel's surface. Their handles extend one type-only `BpmnSurfaceHandle`; the two editable
facades still own their store and teardown order.

**Content out.** Editable surfaces share debounced content-out (300 ms, 1000 ms max wait).
`onContentSaved({ xml })` accepts and awaits `void | Promise<void>`; export and persistence failures
are caught inside each debounced run and reported once through `onError` (or `console.error`), so
later edits still save. Destruction cancels pending work and suppresses disposal-race errors; only a
recreating mode switch delivers the pending save first. `onCommandStackChanged` reports each change
undebounced for the IDE webview's document sync. Both editable surfaces swap the panel's
`debounceInput` for the flushable one (`FlushableDebounceInputModule`, 600 ms), reached through the
public `hasPendingInput()`/`flushPendingInput()`. `flushContentSaved()` is the one capability that
stays internal: only the session needs it.

### Source layout

The package is a `hexagonal` workspace laid out like the core: the subpath entries directly in
`src/`, [the kernel](bpmn-modeler-kernel.md) in `kernel/`, feature folders with role folders
inside, and the presets and module lists in `composition/`
([modeler package layout](workspace-layouts.md#modeler-package-layout)). The export map and every
exported name stayed as they were. Every preset runs on the kernel
([modeler preset](bpmn-modeler-kernel.md#the-modeler-preset) and the sections after it).

## Consequences and enforcement

The public facade, signatures and declared subpaths need compatibility discipline; IDE
protocol adaptation stays private. Optional surfaces add API and stylesheet contracts
and the readonly panel adds dependencies to `/viewer`. The properties-panel fork, layout
alpha, engine descriptors and popup-menu annotation data carry explicit maintenance
costs.

Enforced by [API conformance tests](../../packages/bpmn-modeler/src/publicApi.spec.ts),
[architecture tests](../../packages/bpmn-modeler/src/architecture.spec.ts),
[declaration checks](../../packages/bpmn-modeler/scripts/check-dts.mjs), the
[design](../../packages/bpmn-modeler/scripts/check-design-pure-entry.mjs),
[mode](../../packages/bpmn-modeler/scripts/check-mode-pure-entry.mjs),
[feature reach](../../packages/bpmn-modeler/scripts/check-feature-reach.mjs),
[plugins-free](../../packages/bpmn-modeler/scripts/check-plugins-free-entry.mjs) and
[viewer-surface](../../packages/bpmn-modeler/scripts/check-viewer-surface-bundle.mjs) import
checks, the [plugin loader browser tests](../../packages/bpmn-modeler/src/plugins/service/loadPlugins.browser.spec.ts)
([BPMN plugins](bpmn-plugins.md)),
the [lifecycle](../../packages/bpmn-modeler/src/lifecycleContract.browser.spec.ts) and
[editable-surface](../../packages/bpmn-modeler/src/editableSurfaceContract.browser.spec.ts)
contract tests (every surface, kernel surfaces included; post-destroy lint pushes throw; what the command-stack
and format subscriptions deliver) and the
[session tests](../../packages/bpmn-modeler/src/modeSession/service/modeSession.spec.ts)
(transition failures and teardown). Test-environment limits are in
[Testing](testing.md) and upstream shape gates in
[Dependencies](dependencies.md#private-upstream-apis).

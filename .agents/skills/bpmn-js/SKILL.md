---
name: bpmn-js
description: bpmn-js internals — EventBus, services, modeler lifecycle, copy-paste and the clipboard polyfill. Use when working on bpmn-webview diagram interactions, copy-paste or element templates.
---

# bpmn-js Modeler Internals

This skill covers how the BPMN webview (`apps/bpmn-webview/`) uses the bpmn-js library to render and edit BPMN diagrams, including the copy-paste architecture and clipboard polyfill.

## Modeler Initialization

The public `createModeler(container, options)` factory (`packages/bpmn-modeler/src/composition/createModeler.ts`) is a preset on the kernel: it hands the feature list from `composition/presets/modelerFeatures.ts` (the editing segments in `editingSegments.ts` plus copy as image and element templates) to `createModelerFrom`, which builds `bpmn-js/lib/Modeler` through `createSurface`, and wraps the surface in the `@internal` `BpmnModeler` class (`composition/presets/bpmnModeler.ts`), whose methods delegate to the surface and the features' typed accessors (`elementTemplatesOf`, `layoutOf`, `elementIdsOf`, …).

### Engine Variants

The modeler supports two Camunda engine variants, selected by the `engine` option:

Each engine is a feature: `camunda7()` / `camunda8()` (`packages/bpmn-modeler/src/engines/adapter/in/camunda7Feature.ts` / `camunda8Feature.ts`, one factory per file, both built by the shared `engineFeature()` beside them) carry the upstream panel, behaviours and providers, the engine moddle extension, the properties-panel option defaults, the popup-menu annotation overrides (as the DI value `popupMenuAnnotationOverrides`) and the `diagramTemplate` `newDiagram` opens. `elementTemplates(engine)` adds the engine's template modules. Both load their modules through a dynamic import, so a page only parses the engine it opens. Popup-menu descriptions, search keywords and the replace-menu Templates tab come from `src/popupMenuAnnotations/` and `src/elementTemplates/`: an engine-neutral base set that Design loads as is and each engine overrides where its semantics differ.

- **Camunda 7** — `camunda` moddle extension, plus the C7-late template modules and `transactionBoundaries()`.
- **Camunda 8** — `zeebe` moddle extension, plus example data.

Both variants share the other features in `modelerFeatures` — e.g. `tokenSimulation()`, `appendMenu()`, `createAppendAnything()`, plus translation, lint, layout and element IDs. Read `editingSegments.ts` for the full set. Orca's Implement list (`apps/orca-plugin/src/adapter/out/implementFeatures.ts`) is the segments alone.

### Lifecycle

1. `apps/bpmn-webview/src/main.ts` calls `bootstrap(getHostApi(), { extraModules })`; `composition/bootstrap.ts` is the composition root: it wires the adapters and services of the role folders, resolving the `clipboard` option (see Copy-Paste below), and starts `run()`, the boot phases, once the window has loaded
2. `run()` registers the message listener, starts the host theme adapter, sends `GetBpmnFileCommand` / `GetBpmnModelerSettingCommand` / `GetPropertiesPanelStateCommand`, and awaits the `BpmnFileQuery` from `service/documentSession.ts` (a diff pane branches off to `DiffMode` here and swaps in a router that only follows `LanguageQuery`)
3. `adapter/in/modeController.ts` starts `createModeSession`, which builds the initial surface from the factories in `adapter/out/surfaceFactories.ts`: View → `createViewer`, Design on an untagged model → `createDesigner`, otherwise `createModeler` (each lazily imported via `adapter/out/surfaceModules.ts`)
4. `createModeler` awaits the engine and template features, builds the surface with `createSurface` (the kernel merges the features, installs the FEEL/contenteditable clipboard polyfill when `clipboard` is set, constructs `bpmn-js/lib/Modeler` and applies the `theme`), wraps it in `BpmnModeler`, and afterwards applies the `elementTemplates`, `settings` and `locale` options
5. The webview requests element templates (modeler only) and the lint config (designer/modeler only), then the document session imports the XML through `adapter/out/surfaceDocument.ts`: `loadDiagram(xml)` (`newDiagram()` for an empty file on an editable surface)
6. `bindSurface` (`adapter/in/surfaceBinding.ts`) subscribes the editable handle's `onCommandStackChanged` to the `SyncDocumentCommand` sent with each change and its `onFormatted` to `DiagramFormattedCommand`, and creates the `WebviewStateManager`; the mode controller binds the initial surface after its import and rebinds every surface a mode switch stands up before its import
7. `WebviewStateManager` restores the viewport from `host.getState()`, then — once element templates and settings have arrived — the selection and panel UI state, after which the mode controller opens the strip for mode switches, and finally starts persisting viewport, selection, and drill-down changes

### Modeler Options

The kernel passes the merged feature config to `new Modeler(...)`:
- `container`: the element passed to `createModeler` (the webview's `#js-canvas`)
- `propertiesPanel`: the engine feature's panel defaults, then `parent` from the `propertiesPanel.parent` option (the webview's `#js-properties-panel-mount`) and `feelPopupContainer: container` from `propertiesPanel()`, so FEEL popups stay in the instance's theme scope
- `popupMenu`: `{ defaultTab: BPMN_TAB }` from `elementTemplates()`, so the replace menu files element-template entries under a separate Templates tab
- `alignToOrigin`: `{ alignOnSave: false, offset: 150, tolerance: 50 }` from `alignToOrigin()`
- `moddleExtensions`: merged by prefix, the engine's first and the caller's `moddleExtensions` last; one prefix under two keys still fails, as moddle does
- `propertiesPanelMode`: the normalized `mode` option (only the designer and viewer filters read it; the modeler's filter follows `surfaceMode`)
- `additionalModules`, in order: the kernel's `surfaceMode` and `surfaceRoots` → the kernel defaults from composition (focus/Escape, fit button) → each feature's modules in `modelerFeatures` order (the capability features, then the `clipboard()` feature with the text polyfill last, only with a `clipboard` option) → the caller's `additionalModules`. The module pins (`composition/__snapshots__/presetModulePins/`) hold the flattened order.

## Core bpmn-js Services

Services are accessed via `modeler.get('serviceName')`. Key services used:

| Service                  | Purpose                                                     |
|--------------------------|-------------------------------------------------------------|
| `eventBus`               | Pub/sub event system — all modeler events flow through this |
| `copyPaste`              | Handles element copy/cut/paste operations on the diagram    |
| `moddle`                 | BPMN model factory — used by the paste reviver to reconstruct typed objects |
| `canvas`                 | Diagram canvas — viewport management, zoom, scroll          |
| `elementTemplatesLoader` | Loads element templates from JSON into the modeler          |
| `alignToOrigin`          | Auto-aligns diagram to canvas origin (configurable)         |
| `transactionBoundaries`  | Shows/hides transaction boundary overlays (C7 only)         |

## EventBus Events

### Events This Project Listens To

| Event                      | Where                                                                    | Purpose                                                                                                          |
|----------------------------|--------------------------------------------------------------------------|------------------------------------------------------------------------------------------------------------------|
| `commandStack.changed`     | `packages/bpmn-modeler/src/kernel/service/commandStackChanged.ts` (`onCommandStackChanged`) | Triggered after any modeler command. The webview's `bindSurface` subscribes through the handle; the session's shared `WebviewDocumentSync` exports XML and sends a `SyncDocumentCommand` to the host in a microtask of the change's task. |
| `layout.formatted`         | `libs/bpmn-layout/src/service/surfaceLayout.ts` (`subscribeFormatted`)                   | Triggered once per format run (host command, palette, canvas shortcut); a call joining a run in flight adds none. `bindSurface` reports the outcome to the host as `DiagramFormattedCommand`. |
| `canvas.viewbox.changed`   | `packages/bpmn-modeler/src/kernel/service/viewport.ts`                                  | Triggered on scroll/zoom. Debounced (100ms); `WebviewStateManager` (`service/state.ts`) persists it through its injected `WebviewStateStore.merge`, which calls `host.updateState()`. |
| `copyPaste.elementsCopied` | `libs/bpmn-clipboard/src/adapter/in/BridgedClipboardModule.ts`           | Triggered when elements are copied. Intercepted to write descriptor JSON to system clipboard via extension host. |
| `copyPaste.pasteElements`  | `libs/bpmn-clipboard/src/adapter/in/BridgedClipboardModule.ts`           | Triggered when paste occurs. Intercepted to read descriptor JSON from system clipboard via extension host.       |
| `elementTemplates.errors`  | `packages/bpmn-modeler/src/elementTemplates/service/elementTemplatesAccessor.ts` (`onErrors`) | Triggered when element template loading produces errors. Forwarded to the `onElementTemplatesErrors` callback.   |

### Event Priority System

bpmn-js events use a priority system. Higher priority listeners fire first and can prevent lower-priority listeners from executing by returning `false` or calling `event.stopPropagation()`.

- Default priority: `1000`
- The element-clipboard interceptor in `BridgedClipboardModule` uses priority
  **`2051`** — intentionally above `NativeCopyPaste` (priority `2050`)
  to intercept `copyPaste.elementsCopied` / `copyPaste.pasteElements` before the
  default handler runs

## Copy-Paste Architecture (Three Layers)

Copy-paste in this project operates at three distinct layers. The **default is
the native browser clipboard** — the modeler's `nativeCopyPaste()` feature and the designer register
`bpmn-js-native-copy-paste`'s `NativeCopyPaste`, so a plain browser (the webview
`serve` preview) needs nothing extra (#1374). The first two layers below are the
**host-bridge override**: bpmn-js DI modules in the shared `libs/bpmn-clipboard`
package (`@miragon/bpmn-modeler-clipboard`), built by its `createClipboardModules({
element, text? })` factory and registered only when the webview can't reach the
system clipboard; the third is a document-level polyfill the package installs outside bpmn-js DI. `resolveClipboard`
in `apps/bpmn-webview/src/adapter/out/protocolClipboard.ts` selects between them (native for dev / `clipboard: "native"`, otherwise the
protocol bridge). The two DI modules receive their host bridges through didi
value injection — `elementClipboardBridge` (element JSON) and
`textClipboardBridge` (plain text), each a `{ requestClipboard, writeClipboard }`
pair the factory binds; `text` defaults to `element`. When registered, the
override disables `NativeCopyPaste` (`nativeCopyPaste.toggle(false)`) and takes
over inside the sandboxed VS Code / IntelliJ webview, where the iframe has no
clipboard access.

> Two separate host round-trips: **element** clipboard uses
> `GetClipboardCommand` / `SetClipboardCommand` → `ClipboardQuery`; **text**
> clipboard (labels, FEEL editor) uses `GetTextClipboardCommand` /
> `SetTextClipboardCommand` → `TextClipboardQuery`.

### Layer 1: Diagram Elements (`BridgedClipboardModule`)

Handles copying/pasting of BPMN shapes and connections on the canvas.

**Flow — Copy**:
1. User presses Cmd/Ctrl+C while diagram elements are selected
2. bpmn-js `CopyPaste` module serializes selected elements into a descriptor tree (plain JS objects)
3. `copyPaste.elementsCopied` event fires
4. Our priority-2051 listener intercepts → prefixes the JSON with `"bpmn-js-clip----"` and sends it to the extension host via `SetClipboardCommand`
5. Extension host writes to system clipboard via `vscode.env.clipboard.writeText()`

**Flow — Paste**:
1. User presses Cmd/Ctrl+V while canvas is focused
2. `copyPaste.pasteElements` event fires
3. If `context.tree` already exists (same-editor paste), the interceptor does nothing — bpmn-js handles it internally
4. Otherwise, the interceptor snapshots the current context, returns `false` to cancel the default paste, and sends `GetClipboardCommand` to the extension host
5. Extension host reads system clipboard → responds with clipboard text via `ClipboardQuery`
6. Listener checks for the `"bpmn-js-clip----"` prefix, strips it, and parses the JSON using `createReviver(moddle)` from `bpmn-js-native-copy-paste` — this reviver reconstructs typed BPMN model objects from plain JSON
7. Calls `copyPaste.paste()` with the deserialized tree and the snapshotted context

**Why snapshot the context?** The `return false` in step 4 sets `defaultPrevented: true` on the event context object. Without snapshotting first, the async paste callback would inherit this flag, causing `copyPaste.paste()` to silently abort.

**Why the interceptor?** The webview runs in an iframe without clipboard API access. The extension host mediates clipboard access via `vscode.env.clipboard`.

### Layer 2: Direct-Editing Label Overlays (`LabelClipboardModule`)

Handles copying/pasting text within contenteditable label overlays on the diagram canvas (e.g., when double-clicking a task to edit its name). This targets diagram-js's **direct-editing overlays**, not properties panel inputs — standard INPUT and TEXTAREA elements work natively in VS Code webviews.

**Problem**: diagram-js's `DirectEditing._handleKey` calls `stopPropagation()` on every keydown from the contenteditable overlay. This prevents native clipboard handling from reaching the element. Additionally, VS Code webview iframes lack `clipboard-read`/`clipboard-write` permissions.

**Solution**: `LabelClipboardModule` is a bpmn-js DI module that attaches a **capture-phase** `keydown` listener **on the label element, only while direct editing is active** (scoped tighter than the old document-wide listener). Capture phase fires before bubble phase, so it runs before diagram-js can stop propagation.

```
Capture phase (our listener) → Target → Bubble phase (diagram-js listener)
```

For Cmd/Ctrl+C it reads `window.getSelection()` and writes via the injected `textClipboardBridge.writeClipboard`; for Cmd/Ctrl+V it prevents default, reads via `textClipboardBridge.requestClipboard`, then dispatches a synthetic `ClipboardEvent("paste")`, falling back to `document.execCommand('insertText')` if no handler consumes it.

### Layer 3: FEEL Editor Polyfill + Select-All Guard (`propertiesPanelClipboard.ts`)

The C8 properties panel's FEEL expression editor is **CodeMirror 6**, which lives *outside* the bpmn-js DI context — so the two DI modules above can't reach it. `installContentEditableClipboardPolyfill(roots, { requestClipboard, writeClipboard })` (in `packages/bpmn-modeler/src/clipboard/adapter/in/propertiesPanelClipboard.ts`, installed by the `clipboard()` feature's `clipboardTextPolyfill` module) fills that gap: a capture-phase `keydown` listener that bridges Cmd/Ctrl+C/V on any contenteditable/text-editing surface through the host **text** clipboard. It is a per-instance root registry — the module registers the surface's `surfaceRoots` on `diagram.init` and disposes on `diagram.destroy` (which the kernel also fires when construction throws late); the document listeners and the `execCommand` patch install on the first registration and tear down on the last. Clipboard operations resolve against the root containing `document.activeElement`, so sibling instances route to their own bridge. Direct-editing labels (`.djs-direct-editing-content`) are excluded from the capture keydown so `LabelClipboardModule` owns them without a double paste.

It also guards **Cmd/Ctrl+A**: without it, bpmn-js's `Keyboard` service steals Ctrl+A in a text field and selects all diagram shapes. The polyfill lets Ctrl+A select text within the focused editable element (canvas Ctrl+A stays owned by bpmn-js's `SelectionKeyBindings`).

## Element Templates

Element templates are JSON files that define custom property configurations for BPMN elements. They are loaded by:

1. Extension host sends `ElementTemplatesQuery` with template JSON and the hidden template refs to webview
2. Webview calls `bpmnModeler.setHiddenElementTemplates(refs)`, then `bpmnModeler.setElementTemplates(templates)` → `modeler.get('elementTemplatesLoader').setTemplates(templates)`
3. A later `HiddenElementTemplatesQuery` calls only `setHiddenElementTemplates(refs)`

Hidden templates are filtered where a template is offered, never at loading: the
`elementTemplateOffer` service (`packages/bpmn-modeler/src/elementTemplates/`)
narrows the chooser, a popup filter at priority 100 drops the append, create and
replace entries, and `getDefault` is narrowed on the `elementTemplates` instance
so no hidden default is applied on shape or connection create. `get`, `getLatest`
and `getAll` stay unfiltered for the properties panel.

The webview's handler lives in `apps/bpmn-webview/src/adapter/in/surfaceRequests.ts`; the report of templates the modeler rejects is built by `domain/elementTemplateRejectionReport.ts`.

## Modeler Settings

Settings are sent from the extension host as `BpmnModelerSettingQuery`:

- `alignToOrigin`: boolean — enables/disables auto-align to origin on save
- `showTransactionBoundaries`: boolean — shows/hides transaction boundary overlays (C7 only)
- `favouriteBpmnElements`: string[] — BPMN types pinned at the top of the append menu (max 6)

Applied by `apps/bpmn-webview/src/adapter/in/surfaceRequests.ts` via `bpmnModeler.setSettings()`, which merges the partial settings and immediately applies transaction boundary visibility for C7 engines using `transactionBoundaries.show()` / `transactionBoundaries.hide()`. The engine-neutral designer (Design on an untagged model) has no `setSettings`: it honours only the favourites, through `setFavouriteBpmnElements()`.

The host sends settings (and `UpdateOpenScriptEditorsQuery`) only on load and on change, so the webview remembers the latest of each in `apps/bpmn-webview/src/domain/hostModelerState.ts`: a modeler a mode switch rebuilds gets the settings through `createModeler({ settings })` and, from `adapter/in/modeController.ts`, the open-script locks once its import has finished; a rebuilt designer gets the favourites through `createDesigner({ favouriteBpmnElements })`.

## Theme Handling

The BPMN webview themes each modeler **instance** through `@miragon/bpmn-modeler`
([BPMN modeler: themes and locale](../../../docs/adr/bpmn-modeler-features.md#themes-and-locale)), not by swapping a page stylesheet. The theme CSS (unscoped light base
+ `[data-bpmn-theme="dark"]`-scoped dark overrides) ships inside the main bundle,
and the package toggles a `data-bpmn-theme` attribute on the instance's container
+ properties-panel parent. The shared `libs/editor-chrome/src/theme/adapter/in/hostTheme.ts` adapter
resolves the IDE kind from the VS Code body classes (`vscode-dark` /
`vscode-high-contrast`, watched by a `MutationObserver`) and drives both the
page-level scope and the instance's `setTheme`. The webview routes the instance
theme through `adapter/in/modeController.ts` into the mode session, so the next
surface a mode switch builds starts in the current theme. (DMN uses the same mechanism
through `@miragon/dmn-modeler` with a `data-dmn-theme` attribute — [DMN modeler: themes](../../../docs/adr/dmn-modeler.md#themes).)

## Key Files

- **Public factory**: `packages/bpmn-modeler/src/composition/createModeler.ts`
- **Modeler preset**: `packages/bpmn-modeler/src/composition/presets/createModelerFrom.ts` (builds a modeler over a list), `modelerFeatures.ts` and `editingSegments.ts` (the feature list; the clipboard modules come from `clipboard()` in `src/clipboard/adapter/in/clipboardFeature.ts`) and the `@internal` facade `packages/bpmn-modeler/src/composition/presets/bpmnModeler.ts`
- **Webview composition root and boot phases**: `apps/bpmn-webview/src/composition/bootstrap.ts` (entry: `main.ts`)
- **Document session** (engine-reload latch, deferred language refresh and focus): `apps/bpmn-webview/src/service/documentSession.ts`, on top of the `WebviewDocumentSync` it shares with the DMN webview (host revisions, the serialized modeler-operation queue every import, refresh, mode switch and the engine-reload teardown runs on, host import on arrival, throttled while pushes keep coming, the outbound sync sent with each change, flush handshake): `libs/editor-chrome/src/document/service/webviewDocumentSync.ts`
- **Surface document adapter** (view-preserving re-import, blank diagram, import warnings, align-to-origin after a sync): `apps/bpmn-webview/src/adapter/out/surfaceDocument.ts`
- **Mode controller** (live surface and its binding, mode session callbacks, mode strip and its gating, mode-switch inert lock): `apps/bpmn-webview/src/adapter/in/modeController.ts`
- **Clipboard option** (native, override or host protocol): `apps/bpmn-webview/src/adapter/out/protocolClipboard.ts`
- **Lint wiring** (lint options, host lint pushes, config token echo): `apps/bpmn-webview/src/adapter/out/lintBridge.ts`
- **Host surface requests** (SVG, format, cleanup, scripts, element templates, settings): `apps/bpmn-webview/src/adapter/in/surfaceRequests.ts`
- **Host message routing** (type-keyed handler table, held import-bound replies): `apps/bpmn-webview/src/adapter/in/messageRouter.ts`; which messages an engine reload drops and which wait for the import: `apps/bpmn-webview/src/domain/sessionMessageAdmission.ts`
- **Surface factories and binding** (View/Design/Implement factories; per-surface sync, format reports, C7 variable publisher, state manager): `apps/bpmn-webview/src/adapter/out/surfaceFactories.ts`, `apps/bpmn-webview/src/adapter/in/surfaceBinding.ts`
- **Editor chrome** (canvas, resizer, panel mount, saved panel width and visibility, panel shortcuts): `libs/editor-chrome/src/panel/adapter/in/panelChrome.ts`; the BPMN page's mode strip and the shortcut gate that opens after the restore: `apps/bpmn-webview/src/adapter/in/editorChrome.ts`
- **Element clipboard module** (priority 2051, `createReviver`): `libs/bpmn-clipboard/src/adapter/in/BridgedClipboardModule.ts` (built via `createClipboardModules`)
- **Label overlay clipboard module**: `libs/bpmn-clipboard/src/adapter/in/LabelClipboardModule.ts`
- **FEEL editor + Ctrl+A polyfill** (per-instance root registry + disposer): `packages/bpmn-modeler/src/clipboard/adapter/in/propertiesPanelClipboard.ts`, as a module in `clipboardTextPolyfillModule.ts` beside it
- **Barrel exports**: `apps/bpmn-webview/src/index.ts`
- **Host API wrapper + dev mock** (`getHostApi`/`PreviewHost`): `apps/bpmn-webview/src/adapter/out/host.ts`, `apps/bpmn-webview/src/adapter/out/browserPreview/previewHost.ts`

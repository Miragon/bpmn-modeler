---
name: vscode-webviews
description: VS Code webview internals. Covers HTML serving, CSP and nonces, the Query/Command postMessage protocol, state persistence and theming. Use when changing webview HTML, messaging or getState/setState.
---

# VS Code Webviews

This skill covers how this project serves, secures, and communicates with webviews, the browser-based UI panels that render BPMN/DMN diagrams inside VS Code.

## HTML Generation

Webview HTML is generated at runtime by functions in the host adapters, not served from static files.

### BPMN/DMN Webviews (`WebviewHtml.ts`)

`bpmnEditorUi()` and `dmnModelerHtml()` generate complete HTML documents:

1. **Asset URI resolution:** Webview files are built by Vite and bundled into `dist/apps/vscode-plugin/<webview-name>/`. At runtime, `webview.asWebviewUri()` converts these file-system paths into special `vscode-resource:` URIs that the webview sandbox can load.

2. **Nonce generation:** A random nonce is generated per HTML render, set on the entry script and listed in the shell's CSP (see below).

3. **Theme:** Both webviews theme **per-instance**: the theme CSS ships inside the main `index.css` bundle and a shared host adapter (`libs/editor-chrome/src/theme/adapter/in/hostTheme.ts`) sets a per-package scope attribute (`data-bpmn-theme` / `data-dmn-theme`) from the VS Code body classes, with no `#theme-link`. See [BPMN modeler: themes and locale](../../../docs/adr/bpmn-modeler-features.md#themes-and-locale) (BPMN) and [DMN modeler: themes](../../../docs/adr/dmn-modeler.md#themes) (DMN).

### Deployment Webview (`DeploymentWebviewHtml.ts`)

The deployment sidebar's form markup lives in **one** place:
`apps/deployment-webview/src/adapter/in/formTemplate.ts` (`FORM_TEMPLATE`), which
the bundle injects into `#app` at runtime. Every host shell (Vite `index.html`, the
VS Code `DeploymentWebviewHtml.ts`, the IntelliJ tool-window `WebviewServer.kt`)
ships only an empty `<div id="app"></div>`; none carries a copy of the form.
`DeploymentWebviewHtml.ts` keeps only the CSP nonce + asset-URI injection.
Edit form markup **only** in `formTemplate.ts` (see the Deployment Webview
section in AGENTS.md).

### Add-ons Webview

`apps/add-ons-webview` renders the core's add-on catalog. Its host shells ship
only an empty `<div id="app"></div>` too; `src/adapter/in/addOnsView.ts`
builds the DOM from the model with the DOM API, never `innerHTML`, as the model
holds workspace text. Its protocol is `libs/shared/src/protocol/domain/addOnsView.ts`, and
the core's `AddOnsFeature.attachPanel` answers it, so a host only passes
messages through. VS Code serves it as the Add-ons view
(`apps/vscode-plugin/src/addOns/`: `AddOnsViewHtml.ts`, `AddOnsViewProvider.ts`);
IntelliJ bundles it as the Add-ons tab of its BPMN Modeler tool window.

The page is a list beside a detail pane, in **Workspace** and **Marketplaces**
tabs by `group.kind`, with a search and filter chips; below 640px of the view's
own width (container queries) the detail replaces the list with Back. Its
rules sit in `src/domain/` (the reducer `viewState.ts`, `catalogScope.ts`,
`catalogFilter.ts`, `catalogSelection.ts`, `listContent.ts`), and the
adapters (`toolbar.ts`, `listView.ts`, `detailView.ts`, `emptyStates.ts`)
only draw. Every model text comes from the core; the view's own words (tab
and chip labels, "Needs review", empty and no-match texts, screen-reader
summaries) live only in `src/domain/chromeTexts.ts`. Tab reaches every
control; a widget that keeps `role=tablist` or `role=menu` keeps that role's
arrow keys. It wears the Miragon brand, not the IDE's look (see
[Brand mode](#brand-mode-add-ons-view)).

## Content Security Policy (CSP)

Every shell (BPMN, DMN, form, deployment, add-ons) defines a CSP in a `<meta>` tag and
limits `localResourceRoots` to its bundle directory: `bootstrapWebview` does it
for the editors (DMN also gets `assets/` for `reset.css`),
`DeploymentController.resolveWebviewView` for the deployment sidebar and
`AddOnsViewProvider.resolveWebviewView` for the Add-ons view.
`webviewContentSecurityPolicy(shell, { cspSource, nonce })` in
`apps/vscode-plugin/src/shared/domain/webviewContentSecurityPolicy.ts`
builds all five policies: the directives every shell shares are written once,
and its `BUNDLE_SOURCES` table lists what each bundle adds. A table entry may
only widen `script-src`, `style-src` and the load directives (`img-src`,
`font-src`, `connect-src`, `frame-src`, `object-src`); another key fails the
typecheck and never reaches the policy. Its spec pins each policy, so widen a shell in the
table and in that spec. Every shell spec runs `describeShellPolicy` from
`src/__fixtures__/webviewShell.ts`, which checks only that the shell carries the
builder's policy for its script's nonce and draws a fresh nonce per render. The
BPMN policy:

```text
default-src 'none';
script-src 'nonce-${nonce}' ${webview.cspSource};
style-src ${webview.cspSource} 'unsafe-inline';
img-src ${webview.cspSource} data: https:;
font-src ${webview.cspSource} data:;
base-uri 'none'; form-action 'none'
```

- In BPMN and DMN, `script-src` must include `${webview.cspSource}`: the bundle
  lazy-loads `chunks/**` relative to `index.js`, and the chunk loader's
  modulepreload links carry no nonce. A nonce-only `script-src` breaks
  View/Design/Implement. The form and deployment bundles are one classic
  script each and allow the nonce alone.
- `style-src 'unsafe-inline'` in every shell but the add-ons one: diagram-js,
  the properties panel and CodeMirror set style attributes and inject `<style>`
  elements, and the deployment form's markup carries a style attribute. The
  add-ons page has only its linked stylesheet, so its policy allows
  `style-src ${webview.cspSource}` alone, plus `font-src ${webview.cspSource}`
  for the fonts its bundle ships (Vite `base: "./"` keeps their `url()`s
  relative).
- `img-src data: https:`: element-template icons are `data:` URIs or remote
  URLs (DMN has no templates and omits `https:`).
- The form shell adds what form-js components load at runtime:
  `img-src blob: https:`, `frame-src https:` for iframe components, and for
  document previews `connect-src https:` (they fetch the file) and
  `object-src blob:` (a PDF's `<embed>`).
- The deployment shell allows only its script and its styles: the deployment
  form loads no images or fonts.
- No `'unsafe-eval'` or workers in any shell, and no `connect-src` outside the
  form shell.
- `base-uri 'none'; form-action 'none'` in every shell: `default-src` does not
  cover them.

The VS Code smoke test (`test:vscode:docker`) fails on any CSP console message
from a webview; check it after adding a dependency that injects scripts,
styles, images or fonts.

## Message Protocol

### Direction Convention

Messages are defined in `libs/shared/src/protocol/domain/`:

- **`messages.ts`**: Base `Query` and `Command` abstract classes, plus cross-cutting messages (`SyncDocumentCommand`, `LogInfoCommand`, `LogErrorCommand`).
- **`modeler.ts`**: The modeler-specific concrete message types that extend the base classes. A feature
  with a protocol of its own keeps it in a feature file instead: `addOnsView.ts` (add-ons view) and
  `dmnDiffMessages.ts` (DMN diff panes).

The naming convention:

- **Query** (host → webview): Carries data for the webview to display or apply. Named `*Query` (e.g., `BpmnFileQuery`, `ClipboardQuery`, `BpmnModelerSettingQuery`).
- **Command** (webview → host): Requests an action or reports a state change. Named `*Command` (e.g., `SyncDocumentCommand`, `GetClipboardCommand`, `SetClipboardCommand`).

Each message has a `type` string discriminator used for routing.

### Modeler Message Types (`modeler.ts`)

**Queries (host → webview):**

- `BpmnFileQuery`: delivers BPMN XML, engine type (`c7` | `c8`) and the initial UI locale
- `DmnFileQuery`: delivers DMN XML
- `ElementTemplatesQuery`: delivers the resolved element-template list and the templates hidden from new choices
- `HiddenElementTemplatesQuery`: replaces the hidden templates alone, without re-sending (and re-validating) the list
- `BpmnModelerSettingQuery`: delivers modeler settings (alignToOrigin, showTransactionBoundaries)
- `ClipboardQuery`: delivers clipboard text (host mediates sandboxed reads)

**Commands (webview → host):**

- `GetBpmnFileCommand`: webview is ready; request the BPMN file
- `GetDmnFileCommand`: webview is ready; request the DMN file
- `GetElementTemplatesCommand`: request the current element-template list
- `GetBpmnModelerSettingCommand`: request current modeler settings
- `GetClipboardCommand`: request clipboard text from the host
- `SetClipboardCommand`: ask the host to write text to the clipboard
- `GetDiagramAsSVGCommand`: request an SVG export of the current diagram

### Sending Messages

**Host → Webview** (Query):

```typescript
// EditorSessionStore wraps this (postMessage to the active editor's webview)
webviewPanel.webview.postMessage(query);
```

**Webview → Host** (Command):

```typescript
// host.ts wraps the acquireVsCodeApi() singleton behind HostApi
const host = getHostApi();
host.postMessage(command);
```

The BPMN webview's entry types its host as `BpmnWebviewHost`
(`apps/bpmn-webview/src/port/hostChannel.ts`), which takes only the commands in
`BPMN_EDITOR_COMMAND_TYPES` (`libs/shared/src/surfaces/domain/bpmnEditorCommands.ts`) and
`DIFF_PANE_COMMAND_TYPES` (`libs/shared/src/surfaces/domain/diffPaneCommands.ts`);
`getHostApi` returns it and `bootstrap` takes it. The editor's adapters and
services post through `HostChannel` (same file), which takes only the editor's
list; `bootstrap` narrows its host to it once. `DiffMode` posts through
`DiffPaneChannel` (same file), which takes only the diff pane's list. A new
BPMN editor or diff-pane command goes into its list, or it does not compile.
Declare a channel's `postMessage` as a property (`postMessage: (message: M) => void`),
as `HostApi` does: a method signature compares its parameter bivariantly, so a
narrowed channel would fit a helper that posts any message.

### Receiving Messages

**Host receives Commands:** the host side uses an open/closed `WebviewMessageRouter` (one per editor) instead of a `switch`. The core `EditorSessionLifecycle` (run by `ModelerEditorController` in VS Code and by the IntelliJ bridge) forwards every message into the router; handlers are small factories, host-agnostic ones in `libs/modeler-core`. VS Code registers the Form router one handler at a time in `composition/editorFeature.ts`:

```typescript
// handler factory (libs/modeler-core/src/editorSession/adapter/in/documentMessageHandlers.ts),
// shared by the BPMN, DMN and Form editors
export function syncDocumentHandler(
    service: ModelerDocumentService,
): MessageHandler<SyncDocumentCommand> {
    return async (sync, editorId) => {
        await service.sync(editorId, sync.content, sync.documentRevision);
    };
}

// wiring (composition/editorFeature.ts)
const router = new WebviewMessageRouter()
    .on("GetFormFileCommand", displayDocumentHandler(formService, notifier, "Form editor is ready"))
    .on("SyncDocumentCommand", syncDocumentHandler(formService))
    .on("DocumentFlushedCommand", documentFlushedHandler(flushSvc));

// dispatch (EditorSessionLifecycle) — bracketed by received/processed log lines
editorStore.subscribeToMessageEvent(editorId, (message, id) => router.dispatch(message, id));
```

Adding a webview command is "register one more handler", with no shared `switch` to edit. Multiple handlers can register for the same type and run in registration order. A host that drops a command on purpose says so with `router.ignore(type, reason)`, once and with a non-blank reason, instead of leaving it unrouted; `router.routeOf(type)` reports `handled`, `ignored` (with the reason) or `unrouted`, and a type is never both handled and ignored.

The BPMN and DMN editors' routers come from a table instead: the core `BpmnEditorFeature` (`libs/modeler-core/src/modeler/bpmn/composition/`) and `DmnEditorFeature` (`libs/modeler-core/src/modeler/dmn/composition/`) pass `WebviewMessageRouter.fromTable` a `CommandTable<BpmnEditorCommand>` or a `CommandTable<DmnEditorCommand>`, whose entry per command is its handlers in run order or `{ ignored: reason }`, so a new editor command does not compile until it has one. A `CommandTable`, an `EditorContribution`'s `CommandHandlers` and a browser preview's `PreviewCommandTable` all take the surface's command union, and each row gets the command of its key. Another feature's commands arrive as its `EditorContribution`; a host capability that is absent from `BpmnEditorHostExtensions` or `DmnEditorHostExtensions` turns its commands into ignored entries (a DMN editor without `propertiesPanelState` ignores `SetPropertiesPanelStateCommand`), and the BPMN feature's three document commands are handled or ignored together. Both hosts build the BPMN feature in their `composition/bpmnEditorFeature.ts` and the DMN feature in `composition/editorFeature.ts` (VS Code) and `composition/dmnEditorFeature.ts` (bridge), and each pins the routes it gets in its surface coverage spec (`apps/vscode-plugin/src/composition/webviewSurfaceCoverage.spec.ts`, `apps/modeler-bridge/src/bridge.surfaceCoverage.spec.ts`).

Diff panes are not editor sessions. Both hosts route their commands through the core `createDiffPaneRouter` (`libs/modeler-core/src/diff/service/`), a `CommandTable` over `BpmnDiffPaneCommand` and `DiffPaneHandshakeCommand` (the editor requests the page posts before it knows it is a diff pane) whose handlers get the pane instead of an editor id; an entry missing from `DiffPaneHostExtensions` (swap, pane log) turns its command into an ignored entry. Each host pins those routes in the same surface coverage spec.

**Webview receives Queries** (a switch, as in `apps/dmn-webview/src/adapter/in/hostMessageRouter.ts`; the BPMN webview looks the handler up in a type-keyed table instead, `apps/bpmn-webview/src/adapter/in/messageRouter.ts`):

```typescript
const inbound = asProtocolMessage(message);
switch (inbound.type) {
    case "DmnFileQuery":
        await session.receiveHostFile(inbound);
        break;
    case "PropertiesPanelStateQuery":
        replies.panelState.done(inbound);
        break;
    // ...
}
```

### Request-Response Pattern

Some operations need a response (e.g., clipboard read). The webview sends a Command and waits for a Query response using the `createResolver` utility from `@miragon/bpmn-modeler-editor-chrome`:

```typescript
// Webview side (simplified from apps/bpmn-webview/src/adapter/out/protocolClipboard.ts)
let clipboardResolver = createResolver<ClipboardQuery>();

const requestClipboard = async (): Promise<string> => {
    clipboardResolver = createResolver<ClipboardQuery>();
    vscode.postMessage(new GetClipboardCommand());
    const q = await clipboardResolver.wait(HOST_REPLY_TIMEOUT_MS);
    return q?.text ?? "";
};

// The router hands the ClipboardQuery reply to its handler, which resolves the promise:
// ClipboardQuery: (reply) => clipboardResolver.done(reply)
```

The extension host handles `GetClipboardCommand` by reading the system clipboard via `vscode.env.clipboard.readText()`, then posts a `ClipboardQuery` back to the webview with the text, or with empty text when the read fails, so every request is answered.

Bound every awaited host reply, because a reply can still be lost (e.g. IntelliJ drops best-effort frames while the bridge respawns): `wait(HOST_REPLY_TIMEOUT_MS)` for a single-slot reply, or `createReplyRegistry` (both in `libs/editor-chrome/src/host/service/hostReplies.ts`) when several requests are in flight and each reply carries a `requestId` (workspace definition search). An unanswered request then settles as `undefined`. The initial file requests (`BpmnDocumentSession.waitForInitialHostFile` in `apps/bpmn-webview/src/service/documentSession.ts`, `DmnDocumentSession.openInitialDocument`) deliberately wait indefinitely, since a cold first open can take longer than any backstop.

## State Persistence

Webviews use `vscode.getState()` / `vscode.setState()` to persist state across webview hides/shows (when `retainContextWhenHidden` is not set) or VS Code restarts.

In this project, state persistence is used for **viewport position**:

```typescript
// Save viewport on scroll/zoom
eventBus.on("canvas.viewbox.changed", () => {
    const viewbox = canvas.viewbox();
    vscode.setState({ viewbox });
});

// Restore viewport on init
const state = vscode.getState();
if (state?.viewbox) {
    canvas.viewbox(state.viewbox);
}
```

Note: the BPMN editor sets `retainContextWhenHidden` (its page owns the undo
history), so its page survives a hide and `getState`/`setState` matters only
across a restart. The DMN and Form editors do not: their webviews are torn down
when hidden and recreated when shown, so `getState`/`setState` is the _only_
thing that survives a hide (`VsCodeEditorHandle.postMessage` throws for such a
hidden panel because the webview is gone). A hidden BPMN page takes posts; its
document render goes out marked `hidden`, so the page imports at the slower
hidden cadence, and once more unmarked on show (`EditorSessionStore.postDocumentRender`).
A heavy hidden BPMN page is parked instead (`EditorHandle.park`): its HTML is
swapped for `parkedEditorHtml`, a blank page that only answers a flush, so the
handle reads `unloaded` and `postMessage` throws for it as for a torn-down page
until the tab is shown and the page boots again.
The two side bar views set `retainContextWhenHidden: true` too
(`DeploymentController.ts`, `AddOnsViewProvider.ts`); they use
`registerWebviewViewProvider`, and the core posts nothing to a hidden one.

The Add-ons view persists `PersistedChoices` (`src/domain/viewState.ts`): the
open or closed headers, the tab, each tab's selection and the last reveal id,
each validated on load. Its search and filter chips stay page-local.

## VS Code API in Webviews

The webview gets a limited VS Code API via `acquireVsCodeApi()`. In this
project, the raw API is wrapped behind a host-agnostic `HostApi<S, M>` interface
(from `libs/editor-chrome/src/host/adapter/out/hostApiImpl.ts`) so the same webview code runs under VS Code,
IntelliJ, or a plain browser. Two implementations back it:

- **`HostApiImpl`**: wraps the real `acquireVsCodeApi()` singleton for
  production use. VS Code, IntelliJ and the desktop app inject the same shim.
- **`MockHostApi`**: abstract base for development mocks. The bpmn-webview
  defines `PreviewHost` (in `apps/bpmn-webview/src/adapter/out/browserPreview/`) which extends
  `MockHostApi` and dispatches synthetic responses so the webview can run
  standalone in a browser via `vite serve`. It routes each command from the
  table in `browserPreview/previewCommands.ts`: a new webview command needs a
  row there, an answer or `{ ignored: reason }`, or the webview fails to compile.
  The deployment webview's, the add-ons webview's, the Form editor's, the
  template editor's and the DMN editor's `PreviewHost`s (each in its own
  `adapter/out/browserPreview/`) route the same way. The table's type and its
  router are `PreviewCommandTable` and `routePreviewCommand` in
  `libs/shared/src/surfaces/domain/previewCommandTable.ts`: a table is keyed by its
  surface's command union, and every preview logs a dropped command as
  `[DEBUG] <type> ignored: <reason>`. `replyFromPreview` and the log rows
  `logPreviewDebug` to `logPreviewError` sit in
  `libs/editor-chrome/src/preview/adapter/out/previewOutput.ts`, and the
  reasons more than one preview gives in `previewIgnoreReasons.ts` beside the
  table. A log row writes the text of `webviewLogText`, which the host's
  `routeWebviewLogCommand` logs too: only an error carries its stack. A new
  preview uses them instead of its own copy, so a webview keeps only its
  table, its session and the reasons no other preview gives. A reason is a
  plain string: `previewCommandTables.spec.ts` in `tools/repo-checks` rejects
  an interpolated template literal, a concatenation, a property read or a
  spread that runs at load in a table's modules, since each keeps the table in
  the production bundle, and a literal that spells out a reason
  `previewIgnoreReasons.ts` exports.

```typescript
// apps/bpmn-webview/src/adapter/out/host.ts
export function getHostApi(): BpmnWebviewHost {
    if (process.env.NODE_ENV === "development") {
        return new PreviewHost(); // standalone browser
    }
    return new HostApiImpl<WebviewState, BpmnWebviewCommand>(); // VS Code
}
```

The API surface (the wrapped handle is conventionally named `host`):

```typescript
host.postMessage(message); // Send to host
host.getState(); // Read persisted state; undefined until the first write
host.setState(state); // Replace persisted state
host.updateState(partial); // Merge into persisted state, seeding it when empty
```

## Theme Handling

### Detection

VS Code adds a theme **class** to `document.body` (not a `data-` attribute):

- `vscode-light`: light theme
- `vscode-dark`: dark theme
- `vscode-high-contrast`: high contrast

Both host adapters read these with
`document.body.classList.contains("vscode-dark")` /
`"vscode-high-contrast")` and install a `MutationObserver` on the body
`class` attribute to re-apply the theme when the user switches it live.

### Per-instance scope attribute (BPMN & DMN)

Both webviews theme each modeler **instance** through their package; see the
[BPMN theme decision](../../../docs/adr/bpmn-modeler-features.md#themes-and-locale) and
[DMN theme decision](../../../docs/adr/dmn-modeler.md#themes). The theme CSS (unscoped light base +
`[data-bpmn-theme="dark"]` / `[data-dmn-theme="dark"]`-scoped dark overrides) is
folded into the main `index.css` bundle, so there is no `#theme-link`. The shared
`libs/editor-chrome/src/theme/adapter/in/hostTheme.ts` adapter resolves the IDE kind from the body
classes (`vscode-dark` / `vscode-high-contrast`, watched by a `MutationObserver`)
and drives two sinks: the page-level scope on `<html>` (host chrome + surfaces
with no live instance) and the modeler instance's `setTheme` (BPMN: through
`apps/bpmn-webview/src/adapter/in/modeController.ts`, so a mode switch builds the
next surface in the current theme). The scope attribute
name is passed in per package (`applyPageThemeScope("data-dmn-theme", kind)`), so
each package's CSS stays self-contained. The package still mirrors the resolved
kind onto a legacy `#theme-link` when a consumer links one (a silent no-op
otherwise).

### Brand mode (Add-ons view)

The Add-ons view takes the Miragon brand look, not the IDE's colours. The
host writes `data-cd-theme="light|dark"` (always) and `data-cd-kontrast="hoch"`
(high contrast) on `<html>`: `addOnsViewHtml` from `window.activeColorTheme.kind`
and the `colorTheme` setting through `brandModeOf` (`libs/shared/src/theme/domain/brandMode.ts`),
then a `BrandModeQuery` on every change (`VsCodeBrandModeSignal`) and when the
page asks for its catalog, since a post during its load can be lost. The page
never reads body classes for it. IntelliJ writes the same attributes into its
`/addOns.html` shell and resets them on a LaF or settings change
(`IdeThemeSignal.addOnsApplyJs`); it maps no IDE colour or font for this page.

The stylesheet reads no `--vscode-*` variable (its spec fails on one): it uses
the vendored brand tokens (`libs/editor-chrome/src/theme/adapter/in/brand/cd-tokens.generated.css`,
never edited by hand; listed in `.miragon/brand-assets.yaml`, its checksum in
`.miragon/brand-assets.sha256`), the `--cd-ui-*` roles in
components and the palette only for button, badge and kind surfaces. Geist,
Geist Mono and Lucide ship in the bundle, and the type sizes are the brand's,
so the editor font size does not apply here.

### CSS Custom Properties

VS Code also exposes theme colors as CSS custom properties (e.g., `--vscode-editor-background`). These can be used in webview CSS for seamless theme integration without stylesheet swapping. The Add-ons view is the exception and reads none of them.

## URI Conversion

Files bundled with the extension must be converted to webview-safe URIs:

```typescript
// BPMN_WEBVIEW_PATH === "bpmn-webview"; extensionUri already points at the
// packaged extension root (dist/apps/vscode-plugin), so it is not re-joined.
const baseUri = vscode.Uri.joinPath(extensionUri, BPMN_WEBVIEW_PATH);
const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(baseUri, "index.js"));
```

This converts `file://` paths to `vscode-resource:` URIs that pass the webview's CSP.
See `apps/vscode-plugin/src/shared/adapter/out/WebviewHtml.ts`.

## Key Files

- **BPMN/DMN HTML**: `apps/vscode-plugin/src/shared/adapter/out/WebviewHtml.ts`
- **Deployment HTML shell**: `apps/vscode-plugin/src/deployment/adapter/in/DeploymentWebviewHtml.ts` (CSP + asset URIs only)
- **Shell CSP builder**: `apps/vscode-plugin/src/shared/domain/webviewContentSecurityPolicy.ts`
- **Deployment form markup (single source)**: `apps/deployment-webview/src/adapter/in/formTemplate.ts` (`FORM_TEMPLATE`)
- **Add-ons view**: `apps/add-ons-webview/src/adapter/in/addOnsView.ts` (DOM), `src/domain/viewState.ts` (reducer), `libs/shared/src/protocol/domain/addOnsView.ts` (protocol)
- **Add-ons view shell and provider**: `apps/vscode-plugin/src/addOns/adapter/in/AddOnsViewHtml.ts`, `AddOnsViewProvider.ts`
- **Message router**: `libs/modeler-core/src/editorSession/service/WebviewMessageRouter.ts`
- **Base message types**: `libs/shared/src/protocol/domain/messages.ts`
- **Modeler message types**: `libs/shared/src/protocol/domain/modeler.ts`; DMN diff panes: `libs/shared/src/protocol/domain/dmnDiffMessages.ts`
- **Host API interface + implementations** (`HostApi`, `HostApiImpl`/`MockHostApi`): `libs/editor-chrome/src/host/port/hostApi.ts`, `libs/editor-chrome/src/host/adapter/out/hostApiImpl.ts`
- **Webview host wrapper + mock** (`getHostApi`/`PreviewHost`): `apps/bpmn-webview/src/adapter/out/host.ts`, `apps/bpmn-webview/src/adapter/out/browserPreview/previewHost.ts`
- **Resolver utilities**: `libs/editor-chrome/src/host/service/hostReplies.ts` (`createResolver`, `createReplyRegistry`, `HOST_REPLY_TIMEOUT_MS`)

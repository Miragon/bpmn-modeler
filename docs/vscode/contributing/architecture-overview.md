# Architecture overview

Miragon BPMN Modeler combines embeddable browser modelers with IDE integrations.
Contributors work across three parts: public modeler packages, reusable internal
libraries, and applications that assemble them. The browser packages own the
modeling surfaces; `modeler-core` provides the shared services behind the IDEs.

## Platform map

The same BPMN and DMN packages power the IDE webviews and external browser
applications. Browser applications call their APIs directly. IDE integrations add document
management and host capabilities through a private message bridge.

```mermaid
flowchart TB
    vscode["VS Code"] --> extension["VS Code extension<br/>Node + modeler-core"]
    standalone["Standalone<br/>Theia / Electron"] -->|loads VSIX| extension
    intellij["IntelliJ<br/>Kotlin"] <-->|stdio JSON-RPC| bridge["Bun bridge<br/>modeler-core"]
    extension <-->|postMessage| webviews["BPMN / DMN<br/>webview adapters"]
    intellij <-->|JCEF messages: BPMN, DMN| webviews
    webviews -->|imports| packages["Browser modeler packages<br/>BPMN / DMN"]
    browser["External browser<br/>applications"] -->|imports| packages
    packages -->|composes| libraries["Reusable browser libraries<br/>types, features, styles"]
```

The `modeler-core` labels represent the same library running inside two different
hosts. IntelliJ provides BPMN and DMN visual editors and a deployment tool
window; VS Code registers BPMN, DMN, and Form editors. The standalone app loads
the VS Code extension through Theia's plugin support, with its shell supplied
by `apps/standalone` and `libs/standalone-extension`.

## Package responsibilities

| Location | Responsibility |
| --- | --- |
| `packages/bpmn-modeler` | Public `@miragon/bpmn-modeler` browser API over bpmn-js: modeling, viewing, design, diff, and optional linting. |
| `packages/dmn-modeler` | Public `@miragon/dmn-modeler` browser API over dmn-js: decision diagrams, tables, expressions, and simulation. |
| `libs/modeler-core` | Host-agnostic services for documents, editor sessions, deployment, templates, navigation, scripting, and diff coordination. |
| `libs/modeler-types` | Public-facing model types suitable for inclusion in the published packages, and pure rules browser code shares with the core, compiled without the DOM. |
| `libs/modeler-browser` | The DOM widgets and helpers the published packages and the webviews share: the diff legend, canvas fit and resize, the theme controller. |
| `libs/shared` | Private Command/Query protocol and document-flush rules, compiled without the DOM. |
| `libs/editor-chrome` | The editor pages' private browser runtime: `HostApi`, document sync, panel chrome such as resizing, and host-theme adaptation. |
| Other `libs/` | Reusable feature modules: menus, properties panel, clipboard, navigation, code links, scripting, diff, and translation overlays. |
| `apps/` | Runnable applications and host adapters: IDE integrations, webviews, bridge, and standalone shell. |

The `libs/` workspaces are private and are not published individually. Browser
packages inline the reusable workspace code they need while keeping the upstream
bpmn-io stack as npm dependencies. Shared translations come from the external
`@miragon/bpmn-modeler-i18n` package; `libs/bpmn-i18n-extras` supplies the local
overlay.

`apps/bpmn-webview` and `apps/dmn-webview` adapt the public modeler APIs to host
messages, theme signals, and persisted view state. `apps/form-webview` integrates
form-js editing and preview; `apps/deployment-webview` renders the deployment UI,
with its markup owned by `src/adapter/in/formTemplate.ts`. `apps/add-ons-webview`
renders the core's add-on catalog in VS Code's Add-ons view and IntelliJ's Add-ons
tab, in the Miragon brand look rather than the IDE's colours.

## Boundaries and extension points

**Browser behavior belongs in the modeler packages and reusable feature libraries.**
Their public contracts are factories, instance handles, options, and callbacks.
BPMN offers View, Design, and Implement surfaces, with a mode-session API to
coordinate switching. Optional capabilities connect navigation, code links,
and script editing to a consumer. Linting is an explicitly supplied module;
theme selection is scoped to modeler containers. API details live in the
[BPMN package guide](https://github.com/Miragon/bpmn-modeler/blob/main/packages/bpmn-modeler/README.md)
and [DMN package guide](https://github.com/Miragon/bpmn-modeler/blob/main/packages/dmn-modeler/README.md).

**Host services belong in `modeler-core`.** Features group a pure core
(`domain/`), ports, services and host-independent adapters together. Services access host
facilities through capability ports; adapters implement filesystem, document,
settings, notification, and secret-storage access. Deployment has separate
engine ports and Camunda REST adapters. The core is shared across IDE hosts,
but is not the browser modeler API.

**Host integration belongs in the applications.** VS Code controllers and
adapters are wired through `main.ts` and `composition/`. The IntelliJ bridge has
its own composition modules and RPC adapters. Its document and settings mirrors
let the core read host-owned state synchronously across the asynchronous RPC
boundary; see the
[bridge guide](https://github.com/Miragon/bpmn-modeler/blob/main/apps/modeler-bridge/README.md).

Applications may depend on packages and libraries; packages may depend on
reusable libraries; libraries must not depend back on applications or modeler
packages. Published browser code cannot import `modeler-core`, the private
`shared` protocol or its `editor-chrome` runtime. Architecture specs in both modeler packages, the core, and
the VS Code plugin, together with import rules in the lint config, guard these boundaries.
The VS Code checks also cover host isolation, import cycles, and selected
feature-barrel boundaries.

## Editor communication and lifecycle

Each IDE editor has a browser surface and a host-managed session. The core's
`EditorSessionLifecycle` runs each session the same way on VS Code and in the
IntelliJ bridge; participants add per-editor concerns such as rendering,
settings, linting, and cleanup. VS Code's generic `ModelerEditorController`
serves BPMN, DMN, and Forms through it. The core's `EditorSessionStore` tracks
editor handles, and `WebviewMessageRouter` dispatches incoming messages to
registered handlers. BPMN diff uses coordinated viewer panes.

The private protocol lives in `libs/shared/src/protocol/domain/`: `messages.ts` defines
base and cross-cutting messages, while feature files define their payloads.
**Commands travel webview → host; Queries travel host → webview.** These names
identify direction, rather than a generic request/response mechanism.

```mermaid
sequenceDiagram
    participant W as Webview adapter
    participant H as Host adapter + core
    participant D as Host document
    W->>H: Request file (Command)
    H->>D: Read current content
    D-->>H: XML or Form JSON
    H->>W: Deliver file (Query)
    W->>W: Load surface, user edits
    W->>H: SyncDocumentCommand
    H->>D: Apply accepted changes
    Note over H,D: Suppress own-write echoes and retain external edits
    H->>W: FlushDocumentQuery before save
    W->>H: DocumentFlushedCommand
    H->>D: Apply pending changes, then save
```

The host document is authoritative. Session guards prevent writes originating
in the webview from echoing back as fresh edits, while revisions distinguish
stale updates from current content. Flush coordination drains pending browser
changes before persistence: the core's `PendingEditsFlush` runs before every
VS Code save and before Deploy Diagram or the deployment sidebar's Deploy saves
on either host. The IntelliJ host flushes by itself before every save-all
IntelliJ starts (Ctrl+S, autosave, switching to another application), before
an editor closes, before a respawned bridge re-renders the open editors, and
on Tools ▸ Reload Modeler. Document contents and webview UI state have
separate lifecycles.

## Build and development

Yarn 4 workspaces and `npm-run-all` coordinate the builds:

- `corepack yarn build` builds/checks foundational libraries, then builds the
  browser packages and five webviews in parallel, followed by the VS Code plugin.
- Vite stages webview assets in `dist/webview-staging/`; the host builds package
  those assets. Public browser packages have their own Vite library builds and
  API checks. The VS Code host uses webpack; IntelliJ uses Gradle and the Bun bridge.
- `corepack yarn watch` rebuilds files for the VS Code F5 workflow. A webview's
  `serve` script runs its browser preview; `dev` uses portless for a stable URL.
- `corepack yarn intellij:run` builds the IntelliJ artifacts and starts a sandbox
  IDE. Standalone has its own Theia/Electron build and launch workflow.
- Root Vitest configuration collects application, package, and library tests.
  `corepack yarn docs:build` builds this VitePress site, including Mermaid diagrams.

## Further reading

- [Development](./development) and [release process](./release-process): commands and delivery workflows.
- [IntelliJ development guide](https://github.com/Miragon/bpmn-modeler/blob/main/apps/intellij-plugin/CONTRIBUTING.md) and [standalone guide](https://github.com/Miragon/bpmn-modeler/blob/main/apps/standalone/CONTRIBUTING.md): host-specific setup.
- [Architecture decisions](https://github.com/Miragon/bpmn-modeler/tree/main/docs/adr): rationale for core extraction, package APIs, transports, and modes. Related decisions share a living topic record; superseded choices remain in Git history.
- [AGENTS.md](https://github.com/Miragon/bpmn-modeler/blob/main/AGENTS.md): contributor and coding-agent conventions, with specialist skills for deeper work.

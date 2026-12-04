# `@miragon/bpmn-modeler-editor-chrome`

The browser runtime of the editor pages: the host channel (`HostApi`, `HostApiImpl`, the preview
`MockHostApi`), the webview document sync and flush responder, the panel chrome (`mountPanelChrome`
with `panelChrome.css`, the properties-panel header, edge button, resizer, focus shortcuts and UI
state), the host theme
adapter, global error forwarding and the browser-preview helpers. Every webview and the Orca
editors use it.

Internal workspace, never published.

## Rules

- It speaks the protocol of [`@miragon/bpmn-modeler-shared`](../shared/README.md) and adds the DOM
  around it. Shared compiles without the DOM so its modules stay pure; anything that needs `window`,
  `document` or `acquireVsCodeApi` goes here.
- The ESLint rule `BND-PROTOCOL-PRIVATE` and both modeler packages' architecture specs keep it out of
  the published packages, as they keep `shared` out.
- `theme/adapter/in/hostTheme.ts` maps the host's light or dark signal to an attribute on `<html>`
  and to each modeler's `setTheme`.
- `diagnostics/adapter/in/harvestRecorder.ts` is the translation harvest seam of
  [`bpmn-i18n-extras`](../bpmn-i18n-extras/tools/README.md), wired only in dev builds.

Why it is a workspace of its own is in
[Package boundaries](../../docs/adr/architecture-and-hosts.md#package-boundaries).

## Usage

```ts
import { HostApiImpl, mountPanelChrome } from "@miragon/bpmn-modeler-editor-chrome";
```

A page that mounts the chrome imports `libs/editor-chrome/src/panel/adapter/in/panelChrome.css` by
path.

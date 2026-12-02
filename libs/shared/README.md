# `@miragon/bpmn-modeler-shared`

The private webview ↔ host message protocol for BPMN, DMN and Camunda Forms: the `Query` and `Command`
bases, every message type, the surface command tables, the document-flush reply rules and the brand
mode. `modeler-core`, the modeler bridge, the VS Code extension and every webview use it. It compiles without the DOM, so its entry is a pure module; the browser runtime around it lives in
[`@miragon/bpmn-modeler-editor-chrome`](../editor-chrome/README.md).

Internal workspace, never published: it encodes the internal transport contract.

## Rules

- Anything the published npm packages could need goes to
  [`@miragon/bpmn-modeler-types`](../modeler-types/README.md); this package may import its domain
  entry, never the reverse. [The boundary](../modeler-types/README.md#the-boundary) lists who may not
  import this package.
- No DOM, no `window`, no host bridge: such code goes to `editor-chrome`.

## Usage

```ts
import { BpmnFileQuery, type BpmnEditorCommand } from "@miragon/bpmn-modeler-shared";
```

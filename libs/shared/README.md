# `@miragon/bpmn-modeler-shared`

The private webview ↔ host message protocol for BPMN, DMN and Camunda Forms: the `Query` and `Command`
bases, every message type, the surface command tables, the document-flush reply rules, the line merge
of a document text and the brand mode. `modeler-core`, the modeler bridge, the VS Code extension and every webview use it. It compiles without the DOM, so its entry is a pure module; the browser runtime around it lives in
[`@miragon/bpmn-modeler-editor-chrome`](../editor-chrome/README.md).

Internal workspace, never published: it encodes the internal transport contract.

## Rules

- Anything the published npm packages could need goes to
  [`@miragon/bpmn-modeler-types`](../modeler-types/README.md); this package may import its domain
  entry, never the reverse. [The boundary](../modeler-types/README.md#the-boundary) lists who may not
  import this package.
- No DOM, no `window`, no host bridge: such code goes to `editor-chrome`.

## Layout

Every module sits in a `domain/` folder of its concept, and `src/index.ts` re-exports them all, so
the entry stays pure ([protocol folders](../../docs/adr/workspace-layouts.md#protocol-folders)):

| Folder               | Holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `protocol/domain/`   | `messages.ts` (the `Query` and `Command` bases, sync and log messages), `modeler.ts`, the feature protocols (`addOnsView.ts`, `dmnDiffMessages.ts`, `mergePaneMessages.ts`) and `protocolMessageMap.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `surfaces/domain/`   | each surface's command list, `webviewSurfaces.ts`, the preview command table and its shared reasons, the attributes a host writes into a page's shell                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `flush/domain/`      | the flush queries and reply rules (`documentFlush.ts`), `HostDocumentRevisions`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `textMerge/domain/`  | `mergeTextsByLine`, designIQ's three-way line merge of a document text (MIT, attributed in the file), and `patchText`, which applies its `Hunk`s. `mergeCrossingEdit`, the merge of a page edit that crossed a change of the document, which the core and the emulated extension host both apply, and `flowsDetachedByMerge`, the flows a merged BPMN text draws off the shapes both sides drew them on, which both their gates refuse. Exported only for the crossing simulation, which rebuilds designIQ's other two merges and describes its cases: `diffHunks`, `closingLineBreakHunks`, `withoutClosingLineBreaks` and `lineChanges` |
| `theme/domain/`      | `brandModeOf`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `deployment/domain/` | `deploymentTargets.schema.json`, which the VS Code and IntelliJ builds copy                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

A `*.cases.json` file beside a module holds rows that its spec and a Kotlin test both run.

## Usage

```ts
import { BpmnFileQuery, type BpmnEditorCommand } from "@miragon/bpmn-modeler-shared";
```

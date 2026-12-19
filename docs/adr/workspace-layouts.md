# Workspace layouts

- Status: accepted
- Last reviewed: 2026-12-04

## Context

[Role folders](role-folders.md) says what each role folder holds and which rules read it. Where
the folders sit differs by workspace: a host has one context, the core and the modeler package
have feature folders, the merge, diff and types libraries stages or concepts. This topic records
each workspace's kind and the layout of each sort of workspace.

## Decision

### Workspace kinds

Each workspace declares its kind once in the `"architecture"` field of its
`package.json`; `readWorkspaces` reads it and the repo-level spec fails on a
missing or unknown kind.

| Kind | Workspaces |
| --- | --- |
| `hexagonal` | `libs/modeler-core`, `libs/bpmn-merge`, `libs/bpmn-diff`, `libs/modeler-types`, `libs/modeler-browser`, `libs/editor-chrome`, `libs/bpmn-clipboard`, `libs/flow-navigation`, `libs/bpmn-layout`, `libs/element-ids`, `libs/dmn-diff`, `libs/model-navigation`, `libs/definition-search`, `libs/code-link`, `libs/inline-scripting`, `libs/element-template-chooser`, `tools/architecture-testing`, `libs/shared`, `libs/append-menu`, `packages/bpmn-modeler`, `packages/dmn-modeler`, `apps/vscode-plugin`, `apps/modeler-bridge`, the five webviews, the template builder, `apps/orca-plugin`, `libs/standalone-extension`, `tools/repo-checks` |
| `flat` | `bpmn-i18n-extras`, `libs/properties-panel`, `docs`, `apps/standalone` |

A `flat` workspace holds no role folder, so no folder there
reads as a role nothing checks.

- **Rejected:** a central table of kinds in the repo-level spec, which would sit apart
  from the workspace it describes and pass until someone listed a new one.

### Feature library layout

A diagram-js feature library in `libs/` is `hexagonal`, except the properties panel. It has one
context, so its role folders sit directly in `src/`, placed as in the
[modeler package](#modeler-package-layout):

| Place | Holds |
| --- | --- |
| entries in `src/` | `index.ts` and one file per published subpath, re-exporting role-folder modules, since nothing imports an entry; a DI module literal that registers one role's classes may stay there |
| `composition/` | a DI module or factory that combines roles or picks a default (`createClipboardModules`) |
| `domain/` | pure rules (traversal, menu entries, ID proposals), texts, DI-, command- and event-name constants, and the payload types of events and ports: structural types only, no npm import, not even `import type` |
| `port/` | types only: the host capability the consumer passes in (`ClipboardBridge`), the `XLike` slices of bpmn-js services that a `service/` imports from another file (a slice a file declares for its own use stays in it), a library's own engine seam |
| `service/` | DI services that hold state or orchestrate and register no UI, typed injector accessors, npm algorithm wrappers that UI calls |
| `adapter/in/` | everything diagram-js calls into: providers, command handlers, behaviours, keyboard bindings, Preact UI and DOM, `upstreamInternals/` |
| `adapter/out/` | implementations of the library's own port only |
| not moved | CSS and `.d.ts`, which consumers' paths name and no rule reads |

- **Why:** the role rules and `convention-coverage` then read the libraries as they read the
  package, with no kind of their own, and so does the purity rule (rule 13 of [role folders](role-folders.md)). A feature library renders DOM and diagram-js
  calls it, so it has `adapter/in/`, unlike a library without I/O
  ([placement](role-folders.md#placement)). An `XLike` slice is a `port/` because a `service/`
  calls it and rule 4 bars a service from `adapter/in/`; diagram-js implements it, so it has no
  `adapter/out/`. A slice only one adapter or service calls stays beside it, as `flow-navigation`'s
  keyboard slices, `code-link`'s map client slices and the package's `PopupMenuModeFilter` do. A
  `domain/` type that names a bpmn-js type makes its module impure, as every npm package is, and
  so does a call to bpmn-js' `is`, so `code-link`'s `collectImplementations` is a `service/`.
- **Cost:** the properties panel, a fork kept close to upstream
  ([properties panel](bpmn-modeler-features.md#properties-panel)), stays `flat`, so no role
  rule reads it. The viewer-surface bundle guard (`check-viewer-surface-bundle.mjs`) finds a
  feature library by `bpmn-js` or `diagram-js` in its `dependencies` or `peerDependencies`, not
  by kind, so it covers the panel too; a feature library that declared neither would escape it.
- **Vocabulary two libraries share:** a feature library compiles with the DOM, so no entry of it
  is pure. What another library's `domain/` reads lives in `modeler-types`: the chooser's
  `ElementTemplateView`, its property rules and `TEMPLATE_KEYS` sit in `elements/domain`, which
  the append menu reads too. Rejected: keeping the append menu's entry model and texts out of
  `domain/`. Cost: `modeler-types` holds view types that only two feature libraries read.

### Types library folders

`modeler-types` sorts its files into folders by concept with `domain/` inside
([README](../../libs/modeler-types/README.md#layout)), as the merge and diff libraries do,
so the [role rules](role-folders.md#roles-and-rules) and the fitness functions read it as they read the core. `lifecycle/` is
`service/`: its debounces wait on timers (rule 11) and its store runs the disposers it is
handed. So the root entry is not pure, and `@miragon/bpmn-modeler-types/domain` re-exports
every `domain/` module for `domain/` files and `libs/bpmn-merge`. It replaced the one-file
subpaths, which kept the DOM helpers (#2776) and lodash out of the merge.

- **Why:** decided 2026-11-23 (#2562) for every flat logic library.
- **Rejected:** the lifecycle helpers in `modeler-browser`, which the core's services and
  `editor-chrome` would load for a timer.
- **Cost:** a new `domain/` module is listed in both entries; rule 13 of
  [role folders](role-folders.md) catches a `domain/` file that imports the root entry.

### Protocol folders

`shared` sorts the protocol the same way, with `domain/` inside
([README](../../libs/shared/README.md#layout)): `protocol/` (the messages and their map),
`surfaces/` (each surface's command list, the preview command table, the attributes a host
writes into a page's shell), `flush/` (the flush reply rules, the page's revision tracking),
`textMerge/` (the three-way line merge of a document text, and in `port/` and `service/` the
merge that lays a crossed route through a port),
`theme/` (the brand mode) and `deployment/` (the deployment-targets schema). The root entry
re-exports only `domain/` modules, so it is pure and needs no `/domain` entry; the service has
its own entry, `/crossingEdit`.

- **Why:** as for the types library; the core's, the bridge's and the webviews' `domain/`
  files import the protocol, which they may only while every module its entry reaches is pure.
- **Cost:** a `service/` the protocol ever needs gets an entry of its own, as in
  `modeler-types`; exported from the root, it would turn every `domain/` import of it impure.

### Architecture engine layout

`tools/architecture-testing` reads files and runs the compiler, so it uses `adapter/out/`,
which a library without I/O does not have ([placement](role-folders.md#placement)). Its role
folders sit directly in `src/`: the rules, file kinds, exception bookkeeping, import cycles and
reach, the Kotlin readers and the readers' result types in `domain/`; the readers of a source
text or a given `typescript` program and the purity decision in `service/`; the file, workspace
and tsconfig reads, the native compiler run, `readTypeProgram` and the host predicates on Node's
`isBuiltin` in `adapter/out/`. `composition/` hands `isHostModule` to `hexagonalRules` and
`isPlatformModule` to the purity decision and runs the DOM-only reader on each config's program,
so `src/index.ts` exports `HEXAGONAL_RULES`, `RULES_BY_KIND` and `modulePurity` as before.

- **Why:** rule 7 bars a domain or service from `node:module`, and a list of Node's built-ins
  kept by hand would drift.
- **Cost:** no service calls the readers, so `adapter/out/` implements no port; `composition/`,
  the entry and the specs call it directly. The root entry re-exports every role, so it is not pure: repo-checks'
  `domain/` imports `/domain` (only `domain/` modules, no DOM lib) and is handed `HEXAGONAL_RULES`.

### Modeler package layout

`packages/bpmn-modeler` is `hexagonal` (#2249, decided 2026-11-23). The entries of its export
map sit directly in `src/` (`index.ts`, `diff.ts`, `lint.ts`, `viewer.ts`, `design.ts`,
`mode.ts`, `plugins.ts`); the `/features/*` entries of #2217 go into `src/features/<kebab>.ts`.
`kernel/` is a feature folder of its own and imports nothing
outside itself but `@miragon/bpmn-modeler-types`, `@miragon/bpmn-modeler-browser` and npm
(`kernelImportViolations` in `@miragon/architecture-testing`, which the package's and the core's
architecture specs run, each with the libraries its kernel may import). It holds the
[kernel](bpmn-modeler-kernel.md): the two-phase `KernelSurface` and `SurfaceCore` in `service/`,
`BpmnFeature`, the pure feature merge and the constants of the four kernel DI names in `domain/`
(`kernelNames.ts`), the types of what those names hold in `port/` (`kernelServices.ts`), the
focus/Escape and fit-button modules in `adapter/in/`, the surface handle, the canvas managers, the surface reporter, the shared editable-surface helpers and the
vocabulary two features meet on (`ThemeMode`, `ELEMENT_POPUP_MENUS`). Vocabulary that `libs/properties-panel` or the core
needs too, the mode type and the `surface.mode.changed` event name, lives in
`libs/modeler-types`. `ExecutionPlatformAttributes` moves there as well, into `engine/domain`,
because it reads the platform with the engine detection beside it
(`executionPlatformAttributeNames`, `MODELER_NAMESPACE_URI`). Every other folder but
`composition/` and `testing/` is a feature with role folders inside; `features/` is one too
below its entries, so a file deeper there reaches no other feature either. A feature's
diagram-js and bpmn-js modules and DOM UI are `adapter/in/`, and its factory that returns a `BpmnFeature`
(`clipboard(bridge)`) sits there too, its typed accessor in `service/`. A feature reaches another
folder only through `kernel/`, never through `composition/`, `testing/`, an entry or the
package's own name, since each of those reaches every feature, so features meet through
the kernel DI names, `requires`, optional lookups and the vocabulary in `kernel/domain/`,
never an import; an accessor is for hosts and presets. A surface (`modeler`, `design`, `viewer`, `modeSession`,
`templatePreview`), the folder that holds a `port/publicApi.ts`, is the exception: its handle and
options name what the features behind it offer, so it may import another folder's `port/` and
`domain/` types, type-only. `composition/` holds `createSurface`, the kernel's
default modules, the presets `createModeler`, `createDesigner`, `createViewer` and
`createTemplatePreview`, lint's ID convention for the facades and, in `presets/`, each preset's feature list and facade (the modeler's `@internal`
`BpmnModeler`, `BpmnDesigner`, `BpmnViewer`).
`styles/` and `types/` hold CSS and declarations, which no rule reads.

- **Ports:** `port/` holds contracts and no code: what a host or an embedder supplies (the
  clipboard and lint injection options, `SurfaceFactories`, the capability ports), what a preset
  in `composition/` supplies to a feature's service (`CreatePreviewModeler`), and the handle
  types a host calls. `kernel/port/` holds the surface handle (`BpmnSurfaceHandle`,
  `PendingInputHandle`), the canvas managers' interfaces (`ViewportManager`, `SelectionManager`,
  `RootElementManager`) and `CoreModelerServices`; the managers' implementations stay in
  `kernel/service/`, and the snapshots they hand over (`ViewState`, `ViewportData`) are
  `kernel/domain/`. It also holds, in `kernelServices.ts`, the types of what the four kernel DI
  names hold (`SurfaceModeService`, `SurfaceRoots`, `FlushableDebounceInput`, `DiagramTemplate`)
  and the `SurfaceModeChangedEvent` payload: a feature fills or receives them, so they are
  contracts, while the name constants are plain strings in `kernel/domain/kernelNames.ts`.
  For this package and the [DMN modeler package](#dmn-modeler-package-layout), `port/` departs from the [role table](role-folders.md#roles-and-rules), which
  reads it as driven ports. A handle a host calls is a driving port: only `kernel/service/`
  builds the managers and no service receives one, so `convention-coverage` does not report
  their classes. With the surface handle in `kernel/port/`, the surfaces' `publicApi.ts` files
  import no `service/`. Because `port/` imports only `domain/` and `port/`, the managers'
  interfaces, which the handle names, move with it instead of staying beside their classes in
  `kernel/service/`. Each surface's
  `port/publicApi.ts` also carries its surface's handle, option and factory types
  (`BpmnModelerHandle`, `ModelerOptions`, `CreateModeler`, `BpmnDesignerHandle`,
  `BpmnViewerHandle`, `ModeSessionOptions`, `ModeSession`, `TemplatePreviewHandle`). No technology rule reads `service/`, because the kernel builds
  bpmn-js.
- **Why:** under the flat rules the package was checked only for holding no role folder, and
  `convention-coverage` skipped it. A kind of its own would need rules of its own; the [role rules](role-folders.md#roles-and-rules),
  `convention-coverage` and the purity rule exist already for the core.
- **Cost:** no role, purity, kernel, feature or
  [DI-name](bpmn-modeler-kernel.md#kernel-di-names) exception is left in the package. A feature
  folder that gains a `port/publicApi.ts` becomes a surface and may name other features' types;
  the spec pins the surface list, so that change shows in review. A `new Modeler()` in a feature's `service/` passes every
  import rule; only review and the browser specs catch it. The bundle checks read `bpmnlint`
  anywhere in a chunk but skip the package's own `// src/…` path comments, so the root,
  `/design` and `/mode` may reach lint's accessor, its feature factory `lint()` and lint's `domain/` and
  `port/` in `bpmnlint/`, and nothing else there (the package's architecture spec). A path comment of an
  inlined library or npm package still counts, because it shows what got bundled.

### DMN modeler package layout

`packages/dmn-modeler` is `hexagonal` (#2249, B10 of #2562, decided 2026-12-02) and follows the
[modeler package](#modeler-package-layout) without a kernel: `index.ts` is its one entry,
`modeler/` the surface with `port/publicApi.ts` and in `domain/` the warning types, the operation
errors and the facade's defaults, `composition/` the `createModeler` factory and the `@internal`
`DmnModeler` facade, which wires dmn-js and the adapter modules, `propertiesPanel/adapter/in/` the
group-label provider, `viewEditorInput/adapter/in/` the module that applies waiting view input
before dmn-js clears a view, `searchPad/adapter/in/` the module that carries an open DRD search pad
across an import, `viewDrd/` the way back to the DRD (its link in `domain/`, the button and
the overrides of dmn-js's own chrome in `adapter/in/`), and `diff/` the diff pane: its marks in
`domain/`, its viewer in `service/`, which names `SurfaceThemeMode` rather than reach into
`modeler/`. `styles/` and `types/` stay.
Its `modeler/port/publicApi.ts` holds the handles a host calls (`DmnModelerHandle`,
`DmnPendingInputHandle`), the same departure from the role table as the BPMN package's `port/`.

- **Why:** the role rules, `convention-coverage` and the purity rule read it as they read the BPMN
  package; the published types do not change, since the entry re-exports the same declarations.
- **Cost:** the warning types sit in `domain/`, since the operation errors name them and a
  `domain/` file imports no `port/`; `publicApi.ts` re-exports them type-only. Like the BPMN
  facades, `DmnModeler` declares no `implements` of its handle: built outside `service/`,
  `convention-coverage` would read it as a driven port's implementation outside `adapter/out/`.
  `publicApi.spec.ts` and `createModeler`'s return type keep it conforming. No package spec checks
  imports between its folders, as the BPMN package's feature-import rule does there; review keeps
  `diff/`, `propertiesPanel/`, `searchPad/`, `viewEditorInput/` and `viewDrd/` out of `modeler/`.

## Enforcement

The [repo-level architecture spec](../../tools/repo-checks/src/architecture.spec.ts) reads each
kind and applies its rules; the [modeler package's spec](../../packages/bpmn-modeler/src/architecture.spec.ts)
and the [types library's spec](../../libs/modeler-types/src/architecture.spec.ts) check their
folders; `packages/bpmn-modeler/src/buildGuards.spec.ts` pins how the bundle guard finds the
feature libraries.

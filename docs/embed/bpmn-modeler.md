# @miragon/bpmn-modeler

The reference for developers who embed the BPMN modeler of the Miragon BPMN Modeler in their own web app. `@miragon/bpmn-modeler` is built on [bpmn-js](https://github.com/bpmn-io/bpmn-js): one `createModeler(container, options)` call stands up a modeler with properties panel, linting, clipboard, theming and the Camunda element-template stack, for Camunda 7 and Camunda 8.

## Install

```sh
npm install @miragon/bpmn-modeler
```

The bpmn-io stack (`bpmn-js`, `diagram-js`, `bpmn-js-properties-panel` and others) ships as regular `dependencies`, so one install pulls everything the modeler needs. `tiny-svg` and `@lezer/lr` are direct dependencies only because `bpmn-js-token-simulation` and `@bpmn-io/variable-resolver` import them without declaring them; strict resolvers such as Yarn PnP are not supported yet.

## Usage

```ts
import { createModeler } from "@miragon/bpmn-modeler";
// The modeler's own component styles:
import "@miragon/bpmn-modeler/styles.css";

const canvas = document.querySelector( "#canvas" )!;
const panel = document.querySelector( "#properties" )!;

const modeler = await createModeler( canvas, {
    engine: "c7", // "c7" | "c8"
    propertiesPanel: { parent: panel },
} );

await modeler.loadDiagram( existingXml ); // or modeler.newDiagram()
const xml = await modeler.exportDiagram();
```

### Theming

Theming is **per-instance** and needs no extra `<link>`: importing
`@miragon/bpmn-modeler/styles.css` (above) already ships both looks. The modeler toggles a
`data-bpmn-theme="light" | "dark"` attribute on its container and properties-panel parent, and the
dark rules are scoped under
`[data-bpmn-theme="dark"]`, so two modelers on one page can hold different themes. `theme` defaults
to `"automatic"` (follows `prefers-color-scheme` live); pass `theme: "light"` / `"dark"` to pin one,
or call `modeler.setTheme(...)`
later.

```ts
const modeler = await createModeler( canvas, {
    engine: "c7",
    propertiesPanel: { parent: panel },
    theme: "automatic", // "automatic" (default) | "light" | "dark"
} );
```

The canvas draws from semantic custom properties (`--modeler-canvas`, `--modeler-plot`,
`--modeler-text`, `--modeler-interaction` and their siblings) set on each instance's root. In light they
steer the canvas colours bpmn-io takes from its own variables, such as selection, handles and
breadcrumbs, while the shapes keep bpmn-js's paint and drop feedback keeps bpmn-io's colours; their
light values are bpmn-io's own, so the light canvas looks as bpmn-io draws it. In dark they drive the
whole canvas, shapes included, with the modeler's own greys, and never follow an IDE's colours, even
inside a VS Code webview. To restyle the canvas, set these properties in an unlayered rule on the
instance root itself, `[data-bpmn-theme]` (or `[data-bpmn-theme="dark"]` for dark only): the dark
canvas reads them there, not from an element inside the root. An exported SVG never changes with the
theme.

The properties panel reads the same properties through bpmn-io's `--bio-*` tokens, so set the
`--modeler-*` properties to restyle it too; a `--bio-*` value set on `.bio-theme-parent` no longer
wins.

The palette is an island 12px from the canvas's top-left corner; `--modeler-chrome-opacity` (default
`100%`) and `--modeler-chrome-backdrop` (default `none`) turn it into glass, for example `84%` and
`blur(8px)` in light. The palette, context pad, popup menus and search read the same properties.

**Legacy `#theme-link` fallback.** If you still link a theme stylesheet tagged
`id="theme-link"`, the modeler keeps swapping its href between
`@miragon/bpmn-modeler/light-theme.css` and `.../dark-theme.css` as before — a permanent,
page-global compatibility path. It is optional; a missing
`#theme-link` is a silent no-op. Because it is page-global, it cannot express per-instance themes —
prefer the attribute mechanism (i.e. just `styles.css`). The theme sheets reference the bpmn
font's legacy `bpmn.eot` and `bpmn.svg` beside them in `dist/`, so serve those two files next to
the linked sheet; imported through a bundler, Vite and webpack bundle them by default and esbuild
needs file loaders (`loader: { ".eot": "file", ".svg": "file" }`). Neither path paints your page's
`<body>`: the modeler's sheets style only its own containers, so a dark page background is yours
to set.

> Caveat: setting `data-bpmn-theme` on a page **root** element (`<html>`) themes
> everything below it. Mixing that with two instances that hold *different*
> per-instance themes would let the root value leak; a single-instance page or
> one that never sets the root attribute is unaffected.

## Capabilities & default overrides

Every feature the modeler exposes falls into one of three categories:

- **Engine-intrinsic** — the diagram surface itself (load/export XML, viewport, selection, engine).
  Always present; not a toggle.
- **Opinionated built-in** — on by a sensible default, but one option turns it off or replaces it:
  `linting`, `clipboard`, `theme`, `locale`.
- **Host capability** — off by default; you opt in by supplying a port through
  `options.capabilities`. **An absent capability means the feature's UI cannot appear** — no
  context-pad entries, no lock badges, no dead buttons.

The optional capability ports (`ModelerCapabilities`) are:

| Capability        | Port                  | Wires up                                                                                                                                                             |
|-------------------|-----------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `modelNavigation` | `ModelNavigationPort` | jump-to-element / model navigation (engine-neutral — **also available on `/design` and `/viewer`** via their narrower `DesignerCapabilities` / `ViewerCapabilities`) |
| `codeLink`        | `CodeLinkPort`        | code ↔ diagram linking                                                                                                                                               |
| `scripting`       | `InlineScriptingPort` | inline script editing (**C7 only** — the C8 modeler leaves it unregistered even if the port is supplied)                                                             |
| `definitionSearch` | `DefinitionSearchPort` | "Search other models" at the end of the message / signal / error / escalation group; picking a result copies the definition into the current model (**also on `/design`**) |

```ts
const modeler = await createModeler( canvas, {
    engine: "c7",
    propertiesPanel: { parent: panel },
    capabilities: {
        // Supply only the ports you back with a host; omit the rest.
        codeLink: myCodeLinkPort,
    },
} );
```

### Linked form preview policy

`capabilities.modelNavigation.formPreview` supplies an anchored preview through
`open(request)`. Optional `isAutomaticEnabled(): boolean` and
`onAutomaticChanged(listener): unsubscribe` hooks control automatic previews,
enabled by default, without removing manual preview. The host owns persistence;
the modeler releases the subscription on destruction. This capability also works
on `/design` and `/viewer` with the moddle extensions needed to resolve their
references (see their C8 caveat below).

### Definition search

BPMN cannot reference a message, signal, error or escalation in another file, so
the search field copies the picked definition into the current model (or reuses
an equal one) and links it. Where results come from is up to you: answer
`search({ kind, text })` from your model store or a server; `text` is trimmed
and never empty. `extractModelDefinitions(xml)` lists the
definitions of one BPMN file together with the elements that throw or catch
them:

```ts
import { createModeler, extractModelDefinitions } from "@miragon/bpmn-modeler";

const definitions = otherModels.flatMap(({ path, xml }) =>
    extractModelDefinitions(xml).map((definition) => ({
        ...definition,
        source: { path, label: path.split("/").pop() ?? path },
    })),
);

const modeler = await createModeler(canvas, {
    engine: "c8",
    propertiesPanel: { parent: panel },
    capabilities: {
        definitionSearch: {
            search: async ({ kind, text }) =>
                definitions.filter(
                    (definition) =>
                        definition.kind === kind &&
                        [definition.name, definition.code].some((value) =>
                            value?.toLowerCase().includes(text.toLowerCase()),
                        ),
                ),
        },
    },
});
```

## Escape hatches

For advanced hosts, two options pass straight through to bpmn-js:

- `additionalModules` — extra DI modules layered onto the bundled ones.
- `moddleExtensions` — extra moddle descriptors for a host's own BPMN namespace, so
  custom-namespaced XML parses into typed moddle objects (and the DI modules that depend on those
  types work). They are **merged onto** the engine's bundled `camunda`/`zeebe`/`modeler` moddles; a
  prefix colliding with one of those is **last-wins** (your descriptor overrides the engine's —
  don't do that).

```ts
const modeler = await createModeler( canvas, {
    engine: "c7",
    propertiesPanel: { parent: panel },
    moddleExtensions: {
        bpmiq: { name: "bpmiq", uri: "http://bpmiq/schema", prefix: "bpmiq", types: [] },
    },
} );
```

### Detecting the engine from XML

`createModeler` needs an explicit `engine`. When a host opens an existing diagram,
`detectEngine(xml)` reads the spec-defined `modeler:executionPlatform`
(and, as a secondary signal, `modeler:executionPlatformVersion`) to pick it:

```ts
import { createModeler, detectEngine } from "@miragon/bpmn-modeler";

const engine = detectEngine( xml ) ?? "c7"; // undefined = no platform metadata; the host picks the fallback
const modeler = await createModeler( container, { engine, propertiesPanel: { parent: panel } } );
```

It returns `undefined` for engine-neutral diagrams that carry no platform metadata, so the caller
owns the fallback policy.

## Linting tiers

Linting is an opinionated built-in, but the lint stack is **injection-only**: it lives behind the [
`@miragon/bpmn-modeler/lint`](#lint) subpath and is never bundled by the package. An on-tier passes
a `module` you import from that subpath, so a `linting: false` consumer keeps the whole stack out of
its module graph — in **every** bundling mode, including single-file bundlers where a reachable
internal dynamic import can no longer be tree-shaken.

| `linting`                         | Lint bytes in your bundle | Behaviour                                                                                                                                                                                                                                          |
|-----------------------------------|---------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| *(omitted)*                       | none                      | Off, with a one-time `console.info` migration nudge.                                                                                                                                                                                               |
| `false`                           | none                      | Off entirely — no chip, no overlay. Silent and explicit.                                                                                                                                                                                           |
| `{ module, config? }`             | via your `/lint` import   | On, with the per-mode default or a caller-supplied config. Rules the bundled resolver cannot resolve degrade gracefully and are reported via `LintRunEvent.unresolved` rather than failing the pass.                                               |
| `{ module, results: "external" }` | via your `/lint` import   | The modeler only *paints* results the host computes and pushes through `handle.applyLintResults(...)`; no in-webview linter runs. `module` is still required — the external tier needs it to paint and to service a `startInPageLinting` handback. |

### Config & mode

`config` is either a single `BpmnlintConfig` (applied verbatim in both modes) or a
`{ design?, implement? }` map, so one instance can lint Design and Implement differently — the map
is re-resolved on every `setMode`. Omitting `config`
selects the **per-mode default**:

| Mode        | Default config                                                                                                                                               |
|-------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `implement` | `getDefaultLintConfig({ engine, preset: "modeling" })` — structural + Miragon modeling layer **plus** the Camunda deployability layer for `engine`.          |
| `design`    | `getDefaultLintConfig({ preset: "modeling" })` — the same base **without** the engine layer (the engine-neutral surface has no execution platform to check). |

A **workspace `.bpmnlintrc`** a host hands back through `startInPageLinting` is mode-invariant: it
applies to both modes unchanged, and a `setMode` while it is active only stores the new mode. A
later config-less `startInPageLinting()` (e.g. after the host deletes the workspace file) clears
the handed-back config and resets linting to the per-mode default.
See [BPMN modeler: linting](https://github.com/Miragon/bpmn-modeler/blob/main/docs/adr/bpmn-linting.md#linting).

```ts
import { createModeler } from "@miragon/bpmn-modeler";

const modeler = await createModeler( container, {
    engine,
    propertiesPanel: { parent: panel },
    // The dynamic import keeps the lint stack a separate lazily-fetched chunk;
    // omit `linting` (or pass `false`) and nothing here ever imports it.
    linting: { module: await import("@miragon/bpmn-modeler/lint") },
} );
```

Lint results surface through `onLintResults`, and the in-canvas enable/disable toggle through
`onLintingToggled`. The canvas shows linting as a chip in its bottom-left corner, beside Simulate: a
switch that calls `onLintingToggled`, and the counts of errors and warnings, which show or hide the
marks on the diagram. A warning mark reads `--modeler-warning-strong`.

## Core services & escape hatch

`handle.getService(name)` reaches a diagram-js/bpmn-js DI service by name. Seven names form the
frozen core contract (`CoreModelerServices`), and the overload types them for you:

```ts
const canvas = handle.getService( "canvas" );       // typed as diagram-js Canvas
const modeling = handle.getService( "modeling" );   // typed as bpmn-js Modeling
```

| Name              | Type                         |
|-------------------|------------------------------|
| `canvas`          | diagram-js `Canvas`          |
| `commandStack`    | diagram-js `CommandStack`    |
| `elementRegistry` | diagram-js `ElementRegistry` |
| `eventBus`        | diagram-js `EventBus`        |
| `modeling`        | bpmn-js `Modeling`           |
| `overlays`        | diagram-js `Overlays`        |
| `selection`       | diagram-js `Selection`       |

Any other name is an unstable escape hatch — pass an explicit type argument
(`getService<MyService>("customTranslator")`) or take the `unknown` default:

```ts
const translate = handle.getService<{ translate( s: string ): string }>( "customTranslator" );
```

**Semver:** the seven `CoreModelerServices` names resolve to their bpmn-js/diagram-js-documented
shapes across minor versions. Every other
`getService` name is unstable and may change or disappear without a major bump — prefer a typed
option/method, and open an issue if a name you need is missing.

## Canvas controls

Every surface draws two corners inside its canvas. The bottom left holds Simulate and the lint chip
where those features are on. The bottom right holds the view island: the minimap toggle where the
minimap is on, then zoom out, the zoom level (a click resets it to 100%), zoom in, and fit. A
pointer click hands the keyboard back to the canvas; Enter and Space leave it on the button. The fit
button shows a dot while the canvas holds the keyboard.

| Keys (canvas focused)                                                  | Action                   |
|------------------------------------------------------------------------|--------------------------|
| <kbd>⌘</kbd>/<kbd>Ctrl</kbd> + <kbd>+</kbd> or <kbd>=</kbd>, numpad <kbd>+</kbd> | Zoom in one step |
| <kbd>⌘</kbd>/<kbd>Ctrl</kbd> + <kbd>-</kbd> or <kbd>_</kbd>, numpad <kbd>-</kbd> | Zoom out one step |
| <kbd>⌘</kbd>/<kbd>Ctrl</kbd> + <kbd>0</kbd>, numpad <kbd>0</kbd>      | Zoom to 100%             |
| <kbd>⇧</kbd> + <kbd>1</kbd>                                            | Fit the diagram to view  |

<kbd>⌘</kbd> on macOS, <kbd>Ctrl</kbd> elsewhere. The steps are 22, 30, 41, 55, 74, 100, 135, 182,
246 and 331%, between 20% and 400%; a step starts from the nearest one. The mouse wheel keeps
diagram-js's own zoom. The keys go through diagram-js's keyboard, so a surface created with
`keyboard: { bind: false }` has none. A fit, from the island, <kbd>⇧</kbd>+<kbd>1</kbd>, a load or
`viewport.fitViewport()`, keeps the palette and the bottom row of islands clear. The bpmn.io
watermark keeps the bottom-right corner, with the view island just left of it, so it stays
visible. Your page keeps its own zoom keys
while focus is outside the canvas.

## View state (capture / restore)

`handle.captureViewState()` snapshots *where the user is looking* — the drill-down plane, the
viewbox, and the selection — into a plain `ViewState`, and
`handle.applyViewState(state)` restores it. The same two methods and the same
`ViewState` type are on all three handles (`BpmnModelerHandle`,
`BpmnViewerHandle`, `BpmnDesignerHandle`), so they compose across a mode switch.

```ts
interface ViewState
{
    viewport: ViewportData;
    rootElementId?: string;      // undefined ⇒ top-level plane
    selectedElementIds: string[];
}
```

The intended use is an **instance switch** (View ↔ Design ↔ Implement, which destroys one bpmn-js
instance and stands up another): capture on the old handle,
`destroy()` it, create the new one, `loadDiagram(...)`, then apply.

```ts
const state = current.captureViewState();
current.destroy();
const next = await createViewer( container );   // or createModeler / createDesigner
await next.loadDiagram( xml );
next.applyViewState( state );                    // same plane, viewbox, selection
```

The [`@miragon/bpmn-modeler/mode`](#mode-session) session automates exactly this hand-off (plus
export-before-destroy and a post-destroy fallback), so most hosts never write the switch by hand.

A **re-import on the same instance**, when the text changed outside the modeler (a text editor, Git,
an agent writing the file), goes through `reloadDiagram(xml)` instead of `loadDiagram(xml)`. It
captures the view state, loads the new text and applies the snapshot again, also when the import
fails after it already reset the canvas. Before the first load there is nothing to keep, so it fits
like `loadDiagram`.

When the new text differs from the open diagram only in elements added, removed, replaced or moved
to another container (with their flows, labels and boundary events), names of drawn elements,
positions, sizes, waypoints, label positions, which lane lists a flow node, the order of lists of
drawn elements (drawn in the order a fresh import would draw them), or what an element holds that
the canvas does not draw (documentation, extension elements, a condition, a script, an attribute
such as `camunda:asyncBefore`), `reloadDiagram` patches the canvas instead of importing: it writes
the change into the live elements, and keeps the patch only when the export then equals the incoming
text as this package would write it. The shapes and business objects of every other element stay the
same objects; one that changed its type, its container, a flow's ends or a boundary event's host is
drawn anew, so look an element up by its id after a patch. The undo history keeps every undo and
redo step that holds nothing the change touched; a step that does (an edit of the same name or
property, a move or layout of a moved element or of a flow at one, a create, delete or replace of a
changed element, a step that puts an element into or out of a moved or resized sub-process, pool or
host, a step on an element whose container or host the change replaced, a create, delete, replace,
move or resize of an element the change adds something to or takes something from, a command the package does not know that names one) is dropped with every older undo
step or every later redo step, without a `commandStack.changed` event. An element an undo puts back
goes beside the neighbours it had. Anything else takes the full import: a change of the root (a
process that becomes a collaboration), the plane the user is in or a sub-process around it removed
or replaced, a message, error, signal or escalation added or removed, an element nothing draws
changed in its name or properties (a message, a process in a pool, the definitions), a property that changes how an element is drawn (a marker, a default flow, a condition
on a task's flow), a reordered list nothing draws (an event's definitions, lane sets, the diagrams),
a change to the element the user is typing into or dragging, another element the drag or the
selection around an open label editor holds removed or replaced, a change to what a script open in a tab
writes, an open search pad, or a patch that fails that comparison. A patch fires one
`elements.changed` and then `diagram.patched` (`DIAGRAM_PATCHED`, with the text as `xml`), and no
`diagram.clear`, `import.*` or `commandStack.changed`. A plugin that renews something on
`import.done` listens to `diagram.patched` too. The selection, the view, an open label editor, a
running drag and panel input on other elements stay as they are. A text the parser warns about (an
attribute its element's type does not define, a lane naming a flow node the text lacks) is patched
like any other, and `reloadDiagram` resolves with the parser's warnings, as the full import would.
One whose export would differ (a DI or a reference to a missing element) imports. After a patch a
warning's `element` is the parsed object, not the live business object.

On `createModeler` and `createDesigner`, the elements a `reloadDiagram` text creates or changes against the shown
diagram get the canvas marker `outside-change` until the user selects or edits them, and a removed shape's place shows
for at least four seconds and until the user's next click, selection or edit. The marker never reaches the export or the undo history; `loadDiagram` and `newDiagram` drop
it. To show no marks, override the `.outside-change` rules and `--outside-change-color` in your CSS.

`loadDiagram`, `reloadDiagram` and `newDiagram` check a text before bpmn-js imports it. A text that
does not parse, or holds no diagram or process to draw, is rejected before anything changes: the
promise rejects with an error whose `code` is `"unreadableText"`,
whose message names the first import warnings and whose `cause` is bpmn-js's error. The diagram,
selection, undo history, view and an open label editor stay as they were, and no `import.*` event
fires, so listen to the promise rather than to `import.done` for such a rejection.

Every import on an editable surface (`loadDiagram`, `reloadDiagram`, `newDiagram`) drops the
properties-panel input still waiting in the panel's debounce (a patch keeps it), because it was typed against the
diagram the import replaces; `reloadDiagram` warns for each dropped value. To re-import your own
export, for example after a language change, call `flushPendingInput()` before `exportDiagram()`.

A drag the user holds when `reloadDiagram` runs (a move, connection, resize, waypoint or space tool
drag, or a create, paste or append that follows the pointer) is carried across: it is started again
on the re-imported elements with the same ids, so the release lands in the new diagram. When its
element is gone, or a waypoint drag's connection gained or lost waypoints, the drag ends and a
warning names it.

A label the user types in the canvas's label editor when `reloadDiagram` runs is not committed to
the diagram the import replaces: the editor closes before the import and reopens afterwards on the
element with the same id, with the typed text and caret, still uncommitted. When the incoming text
removed that element or changed its label, the incoming text wins: the editor stays closed, the
element leaves the selection, so a key meant for the editor deletes nothing, and a warning names
the dropped text. `loadDiagram` and `newDiagram` replace the document: they end a running drag and
close an open label editor without carrying either, and warn for nothing they drop.

An open search pad stays open across every import, with its query and the focus, so the next key
still goes into the search. After `reloadDiagram` it searches the new diagram again and keeps the
result the user moved to while it is still found; Escape returns to the plane and selection from
before the search, as far as they still exist, also after a `reloadDiagram` that failed after it
cleared the canvas. After `loadDiagram` or `newDiagram` it shows no results until the next key.
Nothing is warned: a search changes nothing.

```ts
await handle.reloadDiagram( textFromDisk );  // same plane, viewbox and selection, as far as they exist
```

Semantics:

- **Apply order is fixed: root → viewport → selection.** Viewbox coordinates are plane-relative, so
  the plane must switch first; the internals enforce this order, so callers never have to.
- **The top-level plane is never a stored id.** bpmn-js regenerates the implicit root's id on every
  import, so a top-level snapshot carries
  `rootElementId: undefined`, and applying `undefined` leaves the canvas on the top-level plane.
- **Stale references degrade gracefully.** A `rootElementId` whose sub-process no longer exists
  falls back to the top-level plane, fitted to view, since the snapshot's viewbox belongs to the
  gone plane; `selectedElementIds` that are gone are silently skipped — a snapshot taken against a
  since-edited diagram still applies without throwing.
- **An explicit viewport wins over the initial fit.** Every surface fits a loaded (or new) diagram
  to view once its container has a size. An `applyViewState`, `viewport.setViewport` or
  `viewport.centerOnElement` right after the load decides the viewport instead. A viewbox restored
  while the container is still unsized is held and applied once it is laid out;
  `centerOnElement` returns `false` until then.

## Clipboard wire format

Copy/paste defaults to the native browser clipboard; a sandboxed host that cannot reach the system
clipboard from the webview supplies a
`ClipboardBridge` via `options.clipboard`.

The wire format is **engine-agnostic**: a copied element serialises its full moddle tree, and paste
revives it against the *target* modeler's moddle. Pasting across engines therefore **fails soft** —
a Camunda-7 element pasted into a Camunda-8 modeler revives its shared `bpmn:` base, and the reviver
silently drops every extension node whose `$type` the target moddle does not know (`camunda:*` in a
C8 moddle) instead of throwing. `clipboardWireFormat.spec.ts`
is the executable statement of this policy.

## Diff

The diff surface is a companion to `createModeler`, split in two so the data layer runs anywhere:

- **`@miragon/bpmn-modeler/diff`** — a Node- **and** browser-safe subpath with no CSS, bpmn-js,
  i18n, or preact. `computeDiff(beforeXml, afterXml)` compares two documents and returns a
  serializable `DiffResult`.
- **`@miragon/bpmn-modeler/viewer`** — the browser-only rendering primitives (`DiffViewer`,
  `DiffLegend`, `DiffNavigator`) and the in-page two-pane
  `DiffPaneCoordinator`. They wrap the same readonly `NavigatedViewer` the viewer surface uses. *(
  Moved from the root entry in #1439; the root still re-exports them, but those re-exports are
  `@deprecated` and will be removed in a future major.)*

### `DiffResult` (the data layer)

`computeDiff` resolves to a plain-JSON `DiffResult` — it survives
`JSON.parse(JSON.stringify(result))`, so it crosses a webview↔host boundary or a cache untouched:

| Field             | Type                | Meaning                                                            |
|-------------------|---------------------|--------------------------------------------------------------------|
| `added`           | `readonly string[]` | ids present only in *after*, in flow order                         |
| `removed`         | `readonly string[]` | ids present only in *before*, anchored into the after order        |
| `changed`         | `readonly string[]` | ids whose attributes changed                                       |
| `layoutChanged`   | `readonly string[]` | ids that only moved on the canvas                                  |
| `counts`          | `DiffCounts`        | per-category counts (`{ added, removed, changed, layoutChanged }`) |
| `navigationOrder` | `readonly string[]` | merged, deduped, flow-sorted union — the order a stepper walks¹    |

¹ It leaves out connections whose only change is layout (a flow or association that moved with its
shapes); they stay in `layoutChanged` and `counts`, so they are still highlighted.

Ids are sorted by BPMN sequence-flow position (start event → end event) rather than the differ's
insertion order. `sideView(result, side)` projects the result onto one pane's canvas (blanks `added`
on `before`, `removed` on `after`).

Execution properties are engine-aware: Camunda 7 attributes and extension elements and Camunda
8/Zeebe extensions are compared with their moddle-defined types and defaults. Unknown namespaced
attributes are compared textually by qualified name, including on nested extension elements.
Attribute order is insignificant; renaming a custom namespace prefix counts as a textual change.

```ts
// Node — no DOM required:
import { computeDiff } from "@miragon/bpmn-modeler/diff";

const result = await computeDiff( beforeXml, afterXml );
console.log( result.counts ); // { added, removed, changed, layoutChanged }
```

### Two-pane diff (the browser)

```ts
import { computeDiff } from "@miragon/bpmn-modeler/diff";
import { DiffViewer, DiffLegend, DiffPaneCoordinator } from "@miragon/bpmn-modeler/viewer";
import "@miragon/bpmn-modeler/viewer.css";

const before = new DiffViewer( document.querySelector( "#before" )! );
const after = new DiffViewer( document.querySelector( "#after" )! );
await before.importXML( beforeXml );
await after.importXML( afterXml );

const coordinator = new DiffPaneCoordinator( before, after ); // arms viewport lockstep
const result = await computeDiff( beforeXml, afterXml );
coordinator.apply( result );                                   // paints both panes

// One legend per pane, both stepping the shared cursor:
new DiffLegend( document.querySelector( "#before" )!, {
    onPrevious: () => coordinator.previous(),
    onNext: () => coordinator.next(),
} ).update( { counts: result.counts, canStep: coordinator.canStep } );
```

A `DiffViewer` takes optional `additionalModules`, as `createViewer` does; without them
it has no context pad. To share a selection between two panes, report it with
`onSelectedElementChanged` and apply it with `mirrorSelection`, which does not report back:

```ts
import ContextPadModule from "diagram-js/lib/features/context-pad";
import OutlineModule from "bpmn-js/lib/features/outline";

const modules = [ ContextPadModule, OutlineModule ];
const before = new DiffViewer( beforeContainer, { additionalModules: modules } );
const after = new DiffViewer( afterContainer, { additionalModules: modules } );
before.onSelectedElementChanged( ( elementId ) => after.mirrorSelection( elementId ) );
after.onSelectedElementChanged( ( elementId ) => before.mirrorSelection( elementId ) );
```

The listener receives the selected element's BPMN id, or `undefined` when the user clears the
selection or selects several elements. A selected label reports the element it labels; use
`bpmnElementIdOf( element )` for the same id in your own context-pad entries. `mirrorSelection`
clears the selection, and returns `false`, when the element is absent or on a plane the pane does
not show, so a pane never keeps an element its partner no longer selects. It differs from
`SelectionManager.onSelectionChanged` on purpose: that one reports every selection as diagram
element ids (a label as `<id>_label`), which do not identify the same element across two versions.
`importXML` reports nothing, so a pane that imports late does not clear its partner's selection.
When a resize cuts off a selection that was fully in view, only the pane the user selected in, or
the one `selectStep` was given `keepInView: true`, centres it, as a user pan, so `DiffPaneCoordinator` carries the new viewport to the partner; the
mirroring pane stays put. A selection the user panned away from, or one still in full view, stays
where it is. Pass `OutlineModule` with a context pad so the selection is visible.

Neither `DiffNavigator` nor `DiffPaneCoordinator` selects the change a step lands on; it only glows.
To select it, as the modeler's own diff panes do, read `currentChangeId` after a step, and whether
each pane drew it, and call `selectStep` on each pane that draws the change; a pane that does not
draw it gets `selectStep( undefined, … )`, which drops its old selection. `DiffPaneCoordinator`
answers with `drawsCurrentChange( side )`, a `DiffNavigator` of your own with `drawsCurrentChange`.
Like `mirrorSelection`, `selectStep` reports nothing to `onSelectedElementChanged` listeners. Pass
`keepInView: true` on one pane only, the one whose resize should keep the change in view, usually
the after pane or the only one that has the change:

```ts
coordinator.next();
const changeId = coordinator.currentChangeId;
const drawnBefore = coordinator.drawsCurrentChange( "before" );
const drawnAfter = coordinator.drawsCurrentChange( "after" );
before.selectStep( drawnBefore ? changeId : undefined, { keepInView: drawnBefore && !drawnAfter } );
after.selectStep( drawnAfter ? changeId : undefined, { keepInView: drawnAfter } );
```

`DiffPaneCoordinator` keeps the two panes' pan/zoom in lockstep and steps a single shared cursor
across both. Pass its `canStep` to each legend so **Prev** and **Next** are enabled only when there is
a change to step to; without it the legend enables them whenever a count is above zero. A pane that
steps on its own uses `DiffNavigator`: `setChanges( result.navigationOrder )` takes the order as
`computeDiff` returns it, and its `canStep` feeds the legend the same way. The older
`setChanges( view, navigationOrder )` form is deprecated; it still skips the view's connections whose
only change is layout.

The legend and the canvas markers read the modelers' theme roles (see [Theming](#theming)): the
status roles colour the changes (added success, removed danger, changed info, moved warning) and
the accent colours **Next**. Without a theme they look neutral: the system UI font, the bpmn-io blue
and small radii. A `DiffViewer` sets no theme attribute, so the panes show the light look. For dark
or high contrast, set both attributes on the same ancestor of the panes and legends:
`data-bpmn-theme="dark"` for dark, and `data-bpmn-contrast="high"` together with
`data-bpmn-theme="light"` or `"dark"` for high contrast, since the high contrast values apply only
where both attributes sit. To give them your own look, set the `--modeler-*` roles there, as for
the modeler.

**Changed:** the legend no longer reads VS Code's widget colours (`--vscode-*`) or the
`body.vscode-high-contrast` and `body.vscode-light` classes. Inside a VS Code webview, set the
theme and contrast attributes from the IDE's theme instead. It also no longer names Geist: it uses
the `--modeler-font` role, or the system UI font without it.

The legend's `diff-legend__*` classes are styling hooks. To recolour the chip, set its
`--diff-legend-*` custom properties on `.diff-legend` (for example `--diff-legend-surface`,
`--diff-legend-border`, `--diff-legend-text`, `--diff-legend-radius` or
`--diff-legend-primary-surface` for **Next**); for the dark theme, set them under
`[data-bpmn-theme="dark"] .diff-legend`. The chip hides itself, the file name and the swap
button's group with the `hidden` attribute, and the stylesheet's `.diff-legend [hidden]` rule keeps
them hidden. A rule of yours that sets `display` on one of these hooks must not override it.

Call `coordinator.destroy()` to unhook the viewport subscriptions and `viewer.destroy()` to tear each
pane down.

**Semver:** `DiffResult` and the exported signatures are the contract; the flow-order heuristics
that decide *where* an id sorts are not — they may change without a major bump.

## Design & implement mode (runtime)

An **engine-tagged** model (Camunda 7 / 8) can be shown in a documentation-focused **design** view
*without* re-importing or losing engine data. This is a runtime toggle on the **same**
`createModeler` instance — same bpmn-js modeler, same moddle, same behaviours, same command stack:

```ts
const modeler = await createModeler( canvas, {
    engine: "c8",
    propertiesPanel: { parent: panel },
    mode: "design", // "implement" (default) | "design"
    onModeChanged: ( mode ) => console.log( "now in", mode ),
} );

modeler.setMode( "implement" ); // full Camunda surface — no re-import
modeler.getMode();            // "implement"
```

`"design"` reduces the properties panel to its engine-neutral surface (neutral +
host [custom groups](#surviving-design-mode) only) and hides the engine chrome — the
element-template chooser. It also **re-resolves the in-page lint config** for the mode: Design drops
the Camunda deployability layer (so `camunda-compat`
findings the neutral panel cannot act on disappear), and switching back restores it —
see [Linting tiers](#linting-tiers). A host-handed workspace config is mode-invariant. The canvas
chrome (minimap, token simulation, the [view island](#canvas-controls) with its canvas focus dot) is the same in every mode ([BPMN modeler: surfaces and modes](https://github.com/Miragon/bpmn-modeler/blob/main/docs/adr/bpmn-modeler.md#surfaces-and-modes)). Because
nothing in the DI module graph is added or removed on a toggle, `zeebe:*` / `camunda:*` extensions
are **never** at risk: replace and copy-paste keep engine data in both modes, and the drill-down
plane, selection, and undo history survive the toggle.

> **Two routes, one epic.** This runtime toggle is for the **design ↔ implement**
> pair on an *engine-tagged* model. The separate [`/design` subpath](#design-mode)
> (`createDesigner`, a distinct factory) is for *untagged* models and lean hosts
> that want the Camunda stack out of their bundle entirely — it cannot round-trip
> engine data (it has no camunda/zeebe moddle), so it is not a substitute for
> `setMode`. Pick the runtime toggle to preserve engine data; pick the subpath for
> bundle purity.

> **Timer / multi-instance in design mode.** On an engine model these two groups
> are *wholesale-replaced* by the Camunda providers, so their neutral entries are
> not restorable and design mode simply omits them (a pure `/design` panel keeps
> them). See [BPMN modeler: properties panel](https://github.com/Miragon/bpmn-modeler/blob/main/docs/adr/bpmn-modeler-features.md#properties-panel).

### `mode` is unrelated to `theme`

`setMode` (design/implement) and `setTheme` (light/dark) share the "mode" wording but are
independent — the internal theme controller's own `setMode(theme)` is a private collision, not the
handle method.

### `ModelerOptions`

The required fields stand up an instance; every other field turns off / replaces a built-in or wires
a host capability (see [Capabilities](#capabilities--default-overrides)).

| Field                                                                                                                | Type                                   | Default       | Meaning                                                                          |
|----------------------------------------------------------------------------------------------------------------------|----------------------------------------|---------------|----------------------------------------------------------------------------------|
| `engine`                                                                                                             | `"c7" \| "c8"`                         | — (required)  | Camunda engine version. Switching engines = `destroy()` + a new instance.        |
| `engineVersion`                                                                                                      | `string`                               | latest for `engine` | Execution-platform version `newDiagram()` stamps verbatim as `modeler:executionPlatformVersion`. Never applied to loaded diagrams. |
| `propertiesPanel`                                                                                                    | `{ parent: HTMLElement; feelPopupContainer?: HTMLElement }` | — (required)  | The per-instance panel host. FEEL popups open in `feelPopupContainer`, by default the canvas container; pass another element when the canvas is not shown. One outside the canvas container and the panel parent takes the theme like both. |
| `mode`                                                                                                               | `"design" \| "implement"`              | `"implement"` | Initial design/implement mode; toggle live with `setMode`.                       |
| `elementTemplates`                                                                                                   | `object[]`                             | —             | Initial element templates as data (never a path).                                |
| `settings`                                                                                                           | `Partial<BpmnModelerSetting>`          | —             | Align-to-origin, transaction boundaries, favourites.                             |
| `linting`                                                                                                            | `LintingOptions`                       | off           | Lint tier — see [Linting tiers](#linting-tiers).                                 |
| `clipboard`                                                                                                          | `ClipboardOptions`                     | native        | Clipboard override for sandboxed hosts.                                          |
| `theme`                                                                                                              | `"light" \| "dark" \| "automatic"`     | `"automatic"` | Colour theme (independent of `mode`).                                            |
| `locale`                                                                                                             | `string`                               | `"en"`        | UI locale (page-global).                                                         |
| `capabilities`                                                                                                       | `ModelerCapabilities`                  | —             | Host ports (model navigation, code link, scripting).                             |
| `additionalModules` / `moddleExtensions`                                                                             | `unknown[]` / `Record<string, object>` | —             | bpmn-js [escape hatches](#escape-hatches).                                       |
| `onContentSaved` / `onLintResults` / `onLintingToggled` / `onWarning` / `onElementTemplatesErrors` / `onModeChanged` | callbacks                              | —             | Outbound notifications. `onContentSaved(e)` may return a promise (awaited). `onModeChanged(mode)` fires once per actual mode change. |
| `onError`                                                                                                            | `(error: unknown) => void`             | —             | A failing debounced save (export error, or a throw/rejection from `onContentSaved`). Fires once per debounced execution, never after `destroy()`; later edits keep saving. Falls back to `console.error` when unset. |

### Creation failures & `onElementTemplatesErrors`

The factory owns the instance until it resolves: if anything after allocation fails, it destroys
the partial instance (owned DOM and document listeners removed) before rejecting, so the same
container and panel roots can be reused for a retry. The same guarantee holds for `createViewer`
and `createDesigner`.

During creation, `onElementTemplatesErrors` is your control point over a bad `elementTemplates`
set: return normally to continue (valid templates are applied, invalid ones skipped), or throw to
abort — the factory rejects with the thrown error and nothing is left mounted.

### `BpmnModelerHandle`

| Method                                                                                         | Meaning                                                                               |
|------------------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------|
| `loadDiagram(xml)` / `exportDiagram()` / `getDiagramSvg()`                                     | Load / serialise the diagram; a load [fits it to view](#view-state-capture--restore). |
| `reloadDiagram(xml)`                                                                           | Load text that changed outside the modeler and [keep the view](#view-state-capture--restore). |
| `newDiagram()`                                                                                 | Replace the diagram with a fresh empty one stamped for `engine`/`engineVersion`, so it reopens in the same engine and mode; fits it to view like a load. |
| `formatDiagram()`                                                                              | Lay the diagram out left to right as one undoable step; resolves a `LayoutOutcome`.   |
| `cleanupDiagram({ apply? })`                                                                   | Report orphan DI and other leftovers as a `CleanupOutcome`; `apply` removes them.     |
| `proposeElementIds(unchecked?)`                                                                | The rows of a review of [IDs from names](/vscode/features/element-ids) for a host to show in its own panel, as `{ rows }`: each named element's current and new ID, its kind and status (`rename`, `unchecked`, `matches`, `skipped`), whether a counter was added, the element to reveal, and whether the row starts unchecked (`startsUnchecked`, set for process IDs). Without `unchecked`, the rows that start unchecked are unchecked. Also on `BpmnDesignerHandle`. |
| `renameElementIds(unchecked)`                                                                  | Rename every element `proposeElementIds` lists as changing, except the `unchecked` IDs, in one undo step; returns how many IDs changed. Also on `BpmnDesignerHandle`. |
| `setElementTemplates(templates)`                                                               | Push a new template set (data, never a path).                                         |
| `setHiddenElementTemplates(refs)`                                                              | Keep templates, named by `{ id, version? }`, out of new choices: the chooser, the create, append and replace menus and the default template of a new shape or connection. Elements that use one keep it. Replaces the previous set and outlives `setElementTemplates`; a hidden latest version hides its id. |
| `setSettings(settings)`                                                                        | Merge a partial settings update (`colorTheme` excluded — theme is host policy).       |
| `setFavouriteBpmnElements(types)`                                                              | Replace the append/create-menu favourites live; same as `setSettings({ favouriteBpmnElements })`. Also on `BpmnDesignerHandle`. |
| `setElementIdSettings({ followName?, convention?, openReview? })`                              | The convention IDs generated from names follow (`createElementIdConvention()` from [`/lint`](#lint) builds the one of `@miragon/rules/element-id-naming`, with a `.bpmnlintrc`'s options or its Miragon defaults), and whether a still random or generated ID follows its element's name and type, as `setSettings({ elementIdsFollowName })` sets it. `openReview` hands **Review all IDs…** under the ID field to the host's own panel; without it the link is not offered. Also on `BpmnDesignerHandle`. |
| `viewport` / `selection`                                                                       | Viewport (zoom/scroll/fit) and selection accessors.                                   |
| `captureViewState()` / `applyViewState(state)`                                                 | [View state](#view-state-capture--restore) capture/restore across an instance switch. |
| `setTheme(theme)`                                                                              | Switch the colour theme live; a no-op once destroyed.                                 |
| `setMode(mode)` / `getMode()`                                                                  | Switch / read the design-implement mode live (fires `onModeChanged`).                 |
| `applyLintResults(results)` / `applyLintingDisabled()` / `startInPageLinting(config?, token?)` | Host-driven lint state.                                                               |
| `onCommandStackChanged(listener)`                                                              | Every executed, undone or redone edit, undebounced (see below).                       |
| `onFormatted(listener)`                                                                        | The `LayoutOutcome` of every format run, failures included (see below).               |
| `getService(name)`                                                                             | Reach a [core service](#core-services--escape-hatch) or the escape hatch.             |
| `destroy()`                                                                                    | Tear the instance down. Idempotent; every other member except the no-op `setTheme` then throws `NoModelerError`, including host pushes. |

`onCommandStackChanged` and `onFormatted` each return their unsubscribe function and ignore the
listener's return value. An import resets the command stack without a call; for the debounced XML,
use `onContentSaved`. `onFormatted` hands the listener the same plain `LayoutOutcome` that
`formatDiagram()` resolves, whether `formatDiagram()`, the palette entry or the canvas shortcut
started the run. A `formatDiagram()` call made while a run is in flight joins that run and gets no
extra notification. Like every other member, subscribing after `destroy()` throws `NoModelerError`.

### Surviving design mode

A host that registers its own properties-panel provider groups can keep them visible in design mode
by marking their ids on the `customPropertiesGroups` DI registry (an escape hatch reached through
`getService`):

```ts
modeler.getService<{ registerGroups( ids: readonly string[] ): void }>(
    "customPropertiesGroups",
).registerGroups( ["myCustomGroup"] );
```

Neutral BPMN groups survive automatically; only host-added groups need marking. The same
`customPropertiesGroups` registry is available on the [design](#design-mode)
surface and on the [viewer](#viewer)'s opt-in readonly panel.

### Blur of a field in your own groups

An `input` or `textarea` in a panel entry gets its `blur` and `focusout` events, and so its
`onBlur`, only when the user edited it since it took the focus. This keeps a mere visit from
rewriting a value the field cannot show, such as a text with line breaks. A field that needs every
blur, for example to close a list of suggestions, sets `role="combobox"`.

## Viewer

`@miragon/bpmn-modeler/viewer` is a **readonly** surface for view-only permissions and embedded
previews. It wraps bpmn-js's `NavigatedViewer` (mouse + keyboard pan/zoom) plus the selection
outline, an opt-in **readonly**
engine-neutral properties panel (#1443), an opt-in **model-navigation**
context-pad entry (#1445 — the one interaction a readonly surface still offers), and the
browser-only
[diff rendering primitives](#diff) (`DiffViewer`, `DiffLegend`, `DiffNavigator`,
`DiffPaneCoordinator`), plus the mode-invariant canvas chrome every surface shares — the minimap,
the readonly token-simulation variant and the [view island](#canvas-controls) with its canvas focus dot
([surface and mode decisions](https://github.com/Miragon/bpmn-modeler/blob/main/docs/adr/bpmn-modeler.md#surfaces-and-modes)).
Camunda editing and lint stay out of its module graph. The entry includes the shared i18n
translator for `DiffLegend` labels and reaches the optional panel's dependencies, including
`@bpmn-io/properties-panel`, Preact and CodeMirror. Omitting the panel prevents its DI registration;
it does not guarantee those dependencies disappear in every bundling mode.

```ts
import { createViewer } from "@miragon/bpmn-modeler/viewer";
import "@miragon/bpmn-modeler/viewer.css"; // the viewer's own lean stylesheet

const viewer = await createViewer( document.querySelector( "#canvas" )!, {
    theme: "automatic",
} );
await viewer.loadDiagram( bpmnXml );

viewer.selection.onSelectionChanged( ( ids ) => console.log( "selected", ids ) );
```

### `ViewerOptions`

| Field               | Type                               | Default       | Meaning                                                                                                                                                                                                                                                                                     |
|---------------------|------------------------------------|---------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `theme`             | `"light" \| "dark" \| "automatic"` | `"automatic"` | Colour theme; toggles a per-instance `data-bpmn-theme` attribute (same mechanism as the modeler).                                                                                                                                                                                           |
| `propertiesPanel`   | `{ parent: HTMLElement }`          | —             | Opt-in **readonly** properties panel: the engine-neutral panel renders into `parent` with every entry disabled (the viewer registers no `modeling` service). Omitted ⇒ no panel modules load, no DOM added.                                                                                 |
| `capabilities`      | `ViewerCapabilities`               | —             | Engine-neutral host ports. Navigation-only: `{ modelNavigation }` — the one interaction a readonly surface still offers. Present ⇒ a diagram-js context pad with only the navigate entry is registered; omitted ⇒ no `contextPad` service. Same [C8 caveat](#designeroptions) as `/design`. |
| `moddleExtensions`  | `Record<string, object>`           | —             | Extra moddle extensions for a host's own BPMN namespace.                                                                                                                                                                                                                                    |
| `additionalModules` | `unknown[]`                        | —             | Escape hatch: extra render-only bpmn-js DI modules.                                                                                                                                                                                                                                         |

### `BpmnViewerHandle`

`loadDiagram`, `reloadDiagram`, `exportDiagram`, `getDiagramSvg`, `viewport`, `selection`,
`captureViewState`, `applyViewState`, `setTheme`, `getService`, and `destroy` — each
**signature-identical** to its `BpmnModelerHandle` counterpart, so a modeler handle narrows to a
viewer handle with no adapter (a compile-time acceptance criterion). `captureViewState` /
`applyViewState` (see
[View state](#view-state-capture--restore)) make the viewer a valid target for a mode switch —
capture on the editor, apply on the viewer. There is no
`newDiagram`, `setElementTemplates`, `setSettings`, linting, clipboard, or events; the only host
capability is the opt-in `modelNavigation` (see
[`ViewerOptions`](#vieweroptions)).

`getService` is typed against `CoreViewerServices` — the readonly `Pick` of the
[core services](#core-services--escape-hatch): `canvas`, `elementRegistry`,
`eventBus`, `overlays`, `selection`. The editing services (`modeling`,
`commandStack`) are **not registered** on a viewer — even with the properties panel or
model-navigation capability registered — so resolving one throws: the surface is readonly by
construction, not by convention. `contextPad` is registered **only** with
`capabilities.modelNavigation`, and even then it is diagram-js's plain pad (not bpmn-js's, whose
provider injects `modeling`)
carrying only the navigate entry; without the capability, resolving `contextPad`
throws too.

### Kept out of the module graph

`bpmnlint` / `bpmn-js-bpmnlint`, `bpmn-js-create-append-anything`,
`camunda-transaction-boundaries`, and `minisearch` — the Camunda editor stack.
`bpmn-js-token-simulation` (its viewer module) and `diagram-js-minimap` **are**
present: engine-neutral canvas chrome shared by every surface ([BPMN modeler: surfaces and modes](https://github.com/Miragon/bpmn-modeler/blob/main/docs/adr/bpmn-modeler.md#surfaces-and-modes)). The shared i18n translator
(`@miragon/bpmn-modeler-i18n`) **is** present, pulled in by `DiffLegend` for its labels (#1439), and
the engine-neutral panel fork (with
`@bpmn-io/properties-panel`, Preact and CodeMirror) enters the closure for the opt-in readonly panel. The
dedicated build-time purity gate was retired in #1439 as the surface grows custom features; the
viewer still imports **no CSS** and
`check:dts` still guards the dist surface.

### Theming & stylesheet

Load **`@miragon/bpmn-modeler/viewer.css`**, not `styles.css`: the viewer sheet carries the bpmn-js
base diagram/font CSS, the dark-theme diagram overrides, the neutral diff markers + legend chip (so
a diff consumer needs no other sheet), the properties-panel chrome for the opt-in readonly panel,
and the minimap / token-simulation / fit-button / focus-ring chrome — none of the Camunda editor chrome. The
two overlap, so do **not** load both on a viewer-only page.
It references the bpmn font's legacy `.eot` and `.svg` files beside it, which Vite and webpack 5
(with `css-loader`) bundle by default; esbuild needs file loaders for them
(`loader: { ".eot": "file", ".svg": "file" }`).

## Design mode

`@miragon/bpmn-modeler/design` is an **engine-neutral, editable** surface for documentation and
conceptual modelling. It wraps the base bpmn-js `Modeler`
(palette, context pad, modelling, copy-paste, keyboard, search) plus an engine-neutral properties
panel (general / documentation groups only), a minimap, and the neutral UX modules (translate,
append menu, flow navigation). The create, append and replace menus describe each element and
find it by engine-neutral keywords ("child process" finds the call activity) in English and in the
active locale ("Kindprozess" with `locale: "de"`); the C7/C8 modelers add their engine's wording
and keywords ("java delegate", "job worker") on top. It loads **none** of the Camunda editor stack — no Camunda moddles or
behaviors, element templates, or transaction boundaries — so it never carries an execution platform. Linting is
available on the same injection-only seam as the root (omit for none; the engine-neutral Design
config applies), and the lint *stack* still stays out of the design chunk unless you inject it via
`/lint`.

Three surfaces close the feature matrix:

| Surface | Entry                          | Editable | Engine        | Properties panel           |
|---------|--------------------------------|----------|---------------|----------------------------|
| Modeler | `@miragon/bpmn-modeler`        | yes      | Camunda 7 / 8 | engine-bound               |
| Design  | `@miragon/bpmn-modeler/design` | yes      | none          | plain BPMN                 |
| Viewer  | `@miragon/bpmn-modeler/viewer` | no       | —             | neutral, readonly (opt-in) |

To switch a page *between* these surfaces behind a mode menu, reach for
the [mode session](#mode-session) — it orchestrates the three factories rather than replacing them.

### Mode-marker semantics

The marker is the **absence of `modeler:executionPlatform`** on
`bpmn:Definitions`. Route with the exported `detectEngine(xml)`: `undefined` ⇒ this engine-neutral
Design subpath (editable), a detected engine ⇒ Implement (`createModeler`). Fallback for undetected
XML is *editable Design*, not readonly.

This subpath and `createModeler` are **different factories** — moving between them is a host concern
(stamp or strip the execution platform on the XML,
`destroy()` the instance, stand up the other factory; the stamp/strip conversion helpers are
deferred to a follow-up, [BPMN modeler: surfaces and modes](https://github.com/Miragon/bpmn-modeler/blob/main/docs/adr/bpmn-modeler.md#surfaces-and-modes)). It exists for *untagged* models and lean hosts that need the
Camunda stack out of their bundle. To show an *engine-tagged* model in a design view without losing
engine data, do **not**
route here — use the [runtime `setMode` toggle](#design--implement-mode-runtime)
on the same `createModeler` instance instead.

```ts
import { createDesigner, detectEngine } from "@miragon/bpmn-modeler/design";
import "@miragon/bpmn-modeler/design.css"; // the design surface's own stylesheet

const designer = await createDesigner( document.querySelector( "#canvas" )!, {
    propertiesPanel: { parent: document.querySelector( "#panel" )! },
    theme: "automatic",
} );
await designer.loadDiagram( bpmnXml ); // detectEngine(bpmnXml) === undefined

designer.getService( "commandStack" ); // editable: modelling services are present
```

### `DesignerOptions`

| Field                                | Type                               | Default       | Meaning                                                                                                                                                                           |
|--------------------------------------|------------------------------------|---------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `propertiesPanel`                    | `{ parent: HTMLElement }`          | — (required)  | The panel host, as in `createModeler`. Shows only the general / documentation groups.                                                                                             |
| `theme`                              | `"light" \| "dark" \| "automatic"` | `"automatic"` | Colour theme; toggles a per-instance `data-bpmn-theme` attribute.                                                                                                                 |
| `locale`                             | `string`                           | `"en"`        | UI locale — Design mode has translatable UI (unlike the viewer).                                                                                                                  |
| `favouriteBpmnElements`              | `string[]`                         | —             | Element types offered first in the append/create menu (at most six); change them live with `setFavouriteBpmnElements`.                                                            |
| `elementIdSettings`                  | `ElementIdOptions`                 | —             | The convention IDs generated from names follow and whether they follow names, as on the modeler; change them live with `setElementIdSettings`. |
| `clipboard`                          | `ClipboardOptions`                 | native        | Clipboard override for sandboxed hosts.                                                                                                                                           |
| `moddleExtensions`                   | `Record<string, object>`           | —             | Extra moddle extensions for a host's own BPMN namespace.                                                                                                                          |
| `additionalModules`                  | `unknown[]`                        | —             | Escape hatch: extra bpmn-js DI modules.                                                                                                                                           |
| `capabilities`                       | `DesignerCapabilities`             | —             | Engine-neutral host ports. Navigation-only: `{ modelNavigation }`.                                                                                                                |
| `linting`                            | `LintingOptions`                   | off           | Lint tier — see [Linting tiers](#linting-tiers). Injection-only; the engine-neutral Design config resolves automatically (a `{ design, implement }` map uses its `design` entry). |
| `onContentSaved`                     | `(e: ContentSavedEvent) => void \| Promise<void>` | —  | Debounced diagram content (300 ms / 1000 ms maxWait). A returned promise is awaited; a failure routes to `onError`.                                                                |
| `onError`                            | `(error: unknown) => void`         | —             | A failing debounced save (export error, or a throw/rejection from `onContentSaved`). Fires once per debounced execution, never after `destroy()`; later edits keep saving. Falls back to `console.error` when unset. |
| `onLintResults` / `onLintingToggled` | callbacks                          | —             | Lint-run findings and the in-canvas enable/disable toggle.                                                                                                                        |

There is no `engine`, `elementTemplates`, or `settings` — each is engine-bound and rejected at
compile time. Unlike the root `ModelerCapabilities`, the design
`capabilities` set is **navigation-only**: it accepts `modelNavigation`
(engine-neutral) and compile-time-rejects the engine-bound `codeLink` /
`scripting`.

> **C8 caveat.** Without a zeebe moddle, C8-shaped references
> (`zeebe:CalledElement` / `CalledDecision` / `FormDefinition`) parse as generic
> elements whose `$type` keeps the raw XML qname casing (`"zeebe:calledElement"`),
> so the exact `$type` match never fires and no navigate entry appears. Standard
> and C7 references (`calledElement`, `camunda:decisionRef`) work out of the box.
> A consumer who wants C8 navigation on `/design` passes
> `moddleExtensions: { zeebe: … }`.

### `BpmnDesignerHandle`

`loadDiagram`, `reloadDiagram`, `exportDiagram`, `newDiagram`, `formatDiagram`,
`cleanupDiagram`, `getDiagramSvg`, `viewport`, `selection`,
`captureViewState`, `applyViewState`, `setTheme`, `getService`,
`applyLintResults`, `applyLintingDisabled`, `startInPageLinting`,
`setFavouriteBpmnElements`, `proposeElementIds`, `renameElementIds`,
`setElementIdSettings`,
`onCommandStackChanged`, `onFormatted`, and
`destroy` — each **signature-identical** to its `BpmnModelerHandle`
counterpart, so a modeler handle narrows to a designer handle with no adapter.
The outcome types `LayoutOutcome`, `CleanupOutcome` and `CleanupStatus` are exported from `/design` too.
`captureViewState` / `applyViewState` (see
[View state](#view-state-capture--restore)) carry the user's plane, viewbox, and selection across a
mode switch. `getService` is typed against `CoreDesignerServices`, which equals the full
[core services](#core-services--escape-hatch) set (`modeling` and `commandStack`
included) — the surface is editable by construction. Unlike the engine-bound
`BpmnModelerHandle.newDiagram()`, the designer's `newDiagram()` uses the base bpmn-js template,
which carries **no** `modeler:executionPlatform`, so a fresh diagram stays engine-neutral in Design mode.

### Guaranteed absent from the module graph

`camunda-bpmn-moddle` / `zeebe-bpmn-moddle`, `camunda-bpmn-js-behaviors`, `camunda-transaction-boundaries`,
`bpmn-js-element-templates`, `@miragon/create-append-c7`, and `minisearch`. The lint stack
(`bpmnlint` / `bpmn-js-bpmnlint` / `@miragon/bpmnlint-plugin-rules`)
is **also** absent from the design chunk **unless you inject it** via `/lint` — the designer
references only the lint *types*, so an omitted `linting` keeps the stack out. A build-time gate
(`scripts/check-design-pure-entry.mjs`) fails the build if any of these reappears.
`preact` and CodeMirror (`@codemirror/*`) **are** present (legitimate dependencies of the
engine-neutral properties panel), as are
`diagram-js-minimap` and `bpmn-js-token-simulation` — the engine-neutral canvas chrome every surface
shares ([BPMN modeler: surfaces and modes](https://github.com/Miragon/bpmn-modeler/blob/main/docs/adr/bpmn-modeler.md#surfaces-and-modes)).

### Theming & stylesheet

Load **`@miragon/bpmn-modeler/design.css`**, not `styles.css`: the design sheet carries the bpmn-js
base diagram/font CSS, the engine-neutral panel and append-menu chrome, the minimap, token
simulation, the [view island](#canvas-controls) with its canvas focus dot, and the lint chrome (hide-until-configured, so it costs
nothing unless you inject linting), plus the dark-theme overrides — none of the Camunda editor
chrome. The two overlap, so do **not** load both on a design-only page.
It references the bpmn font's legacy `.eot` and `.svg` files beside it, which Vite and webpack 5
(with `css-loader`) bundle by default; esbuild needs file loaders for them
(`loader: { ".eot": "file", ".svg": "file" }`).

## Mode session

`@miragon/bpmn-modeler/mode` is the View ↔ Design ↔ Implement session that owns the single live
surface for a page and switches it between modes: a Design↔Implement change on a tagged model is a
live `setMode` toggle (undo/selection/plane survive), anything else exports → destroys → recreates →
restores the view state, with a post-destroy fallback so the page is never handle-less. Before the
destroy, a recreate delivers the outgoing surface's pending `onContentSaved` and waits for a returned
promise, so an edit made just before the switch is saved; `session.destroy()` and a surface's own
`destroy()` drop it. It
value-imports **no** bpmn-js / Camunda code — **you inject the per-mode surface factories** — so it
stays out of a viewer-only consumer's bundle.

```ts
import { createModeSession, mountModeTabs } from "@miragon/bpmn-modeler/mode";
import "@miragon/bpmn-modeler/mode.css";
import { createModeler } from "@miragon/bpmn-modeler";
import { createViewer } from "@miragon/bpmn-modeler/viewer";
import { createDesigner } from "@miragon/bpmn-modeler/design";

const session = await createModeSession( {
    container: document.querySelector( "#canvas" )!,
    engine: detectEngine( xml ), // "c7" | "c8" | undefined
    // The present factories decide the available modes. On a tagged model the
    // `implement` factory serves *both* Design and Implement via `ctx.mode`.
    surfaces: {
        view: ( { container, theme } ) =>
            createViewer( container, { theme, propertiesPanel: { parent: panel } } ),
        design: ( { container, theme } ) =>
            createDesigner( container, { theme, propertiesPanel: { parent: panel } } ),
        implement: ( { container, theme, mode, engine } ) =>
            createModeler( container, { engine, mode, theme, propertiesPanel: { parent: panel } } ),
    },
    initialMode: savedMode, // vetted against availability + the engine rule
    onSurfaceCreated: ( handle ) => bindPerInstanceState( handle ),
    onModeChanged: ( mode, transition ) => persist( mode ),
} );

// The session builds the initial surface but loads no diagram — you own the first import.
await session.getHandle().loadDiagram( xml );

// The tabs are a separate opt-in export; they render only for two+ modes. `panelHeader` sits
// inside `panel`, so the tabs follow the theme the modeler sets there.
const tabs = mountModeTabs( {
    tabsEl: panelHeader,
    host: panel,
    modes: session.availableModes(),
    onSelect: ( mode ) => void session.requestMode( mode ),
} );
tabs.render( { mode: session.getMode(), engine, busy: false } );
```

Supply a single factory and the session has one mode and the tabs render no control (the "single
mode ⇒ no control" guarantee):

```ts
const viewerOnly = await createModeSession( {
    container,
    engine: undefined,
    surfaces: { view: ( { container, theme } ) => createViewer( container, { theme } ) },
} );
viewerOnly.availableModes(); // ["view"] — mountModeTabs renders no tabs
```

### `ModeSessionOptions`

| Field                  | Type                               | Meaning                                                                                    |
|------------------------|------------------------------------|--------------------------------------------------------------------------------------------|
| `container`            | `HTMLElement`                      | The shared canvas every surface mounts into.                                               |
| `engine`               | `DetectedEngine`                   | `"c7" \| "c8" \| undefined` — drives availability (`implement` needs a tagged model).      |
| `surfaces`             | `SurfaceFactories`                 | The per-mode factories you inject; the present set decides the available modes.            |
| `initialMode`          | `string \| null`                   | Requested start mode (saved / host default / `?mode=`), vetted by `resolveInitialMode`.    |
| `theme`                | `"light" \| "dark" \| "automatic"` | Forwarded to every surface and to `setTheme`. Default `"automatic"`.                       |
| `onSurfaceCreated`     | `(handle, mode) => void`           | After each factory returns, before `loadDiagram` — rebind per-instance subscriptions here; edit events need none (`ModeSession.onContentChanged`). |
| `onModeChanged`        | `(mode, transition) => void`       | Once per applied change; `transition` is `"toggle"` / `"recreate"` / `"fallback"`.         |
| `onSwitchStateChanged` | `(busy: boolean) => void`          | Enters/leaves a recreate's handle-less window (drive `aria-busy` / `inert`).               |
| `beforeDestroy`        | `() => void \| Promise<void>`      | Runs before `destroy()` on a recreate, once the outgoing surface's pending properties-panel input is applied, the diagram exported and the surface's pending `onContentSaved` delivered — flush pending host sync here. |
| `onError`              | `(error: unknown) => void`         | A switch failed (applying the pending properties-panel input, capture, export or `beforeDestroy`, and the post-destroy path). Fires **twice** when the fallback surface itself also fails, after which the session holds no live surface until the next `requestMode`. |

### `ModeSession`

`getMode()`, `getHandle()`, `availableModes()`, `isAvailable(mode)`,
`requestMode(mode)` (ignored when unavailable / a no-op / mid-switch / after `destroy()`; resolves when applied),
`setTheme(theme)`, and `destroy(): Promise<void>` (idempotent; awaits an in-flight switch and
tears down whichever surface that transaction owns, so no callbacks fire after it).

`onContentChanged(listener)` reports each edit on whichever editable surface is live, across every
switch, and returns its unsubscribe function, so a host saves on edits without rebinding in
`onSurfaceCreated`. `flushPendingInput()` applies a value the properties panel still debounces;
call it before `getHandle().exportDiagram()` for a save, and before you export to re-import. An
import drops that value instead. Both do nothing on the viewer.

```ts
session.onContentChanged( () => scheduleSave() );

async function save(): Promise<void> {
    session.flushPendingInput();
    await write( await session.getHandle().exportDiagram() );
}
```

### Narrowing the live surface

`getHandle()` returns the viewer, designer or modeler. Narrow it with `isEditableSurface` (designer
or modeler: `newDiagram`, `formatDiagram`, `cleanupDiagram`, `applyLintResults`, `onCommandStackChanged`,
`flushPendingInput`) and `isModelerSurface` (the modeler: `setMode`, engine members), exported from
both `@miragon/bpmn-modeler` and `/mode`, instead of checking for a member:

```ts
import { isEditableSurface } from "@miragon/bpmn-modeler/mode";

const surface = session.getHandle();
if ( xml.trim() === "" && isEditableSurface( surface ) ) {
    await surface.newDiagram();
}
```

### `mountModeTabs`

View · Design · Implement as tabs (`.mode-tabs`, each a `.mode-tab[role=tab][data-mode]`). They
replace the content of `tabsEl`, for example your properties panel's header, and give it back on
`destroy()`. `host` gets `data-surface-mode` / `aria-busy`, and `modes` (default all three) chooses
which tabs show. Below two modes they mount nothing and leave `tabsEl` as it is. A click, Enter or
Space chooses a tab; the arrow keys, Home and End only move focus, because a switch may rebuild the
surface. An unavailable mode (Implement on an untagged model) is `aria-disabled` with the reason as
its tooltip. `onEscape` runs on Escape, e.g. to return focus to the canvas. `translate` /
`onLabelChange` default to the package i18n; pass your own for a host with a different translator.
In a narrow header the tabs shrink with an ellipsis and keep their full names for assistive
technology. After a click, Enter or Space that rebuilds the surface, the chosen tab gets the focus
back. Put `tabsEl` inside the properties panel parent you hand the modeler, which carries
`data-bpmn-theme`, or set that attribute on an ancestor both share; otherwise the tabs keep the
light look.

### `mountModeStrip` (deprecated)

The mode chip and the menu it opens, replaced by `mountModeTabs` and removed in a later minor. The
chip (`.mode-chip`) mounts into `stripEl`, a direct child of the diagram container: `mode.css` puts
it in the canvas's top-left corner, right of the palette, where a drilled-down subprocess's
breadcrumbs also start, so the two overlap there. The menu (`.mode-menu`) is
positioned `fixed` and clamped to the viewport. `resizerEl`, `revealPanel` and `MODE_BADGE` are
ignored.

### Guaranteed absent from the module graph

`bpmn-js`, `diagram-js`, the Camunda engine stack (`camunda-*` / `zeebe-*`), the lint stack, the
bpmn-io panel primitives (`@bpmn-io/*`), and the engine-bound properties panel. A build-time gate
(`scripts/check-mode-pure-entry.mjs`) fails the build if any reappears — the surfaces are injected,
never imported.

### Theming & stylesheet

Load **`@miragon/bpmn-modeler/mode.css`** for the tabs, the deprecated chip and menu, and the
panel-host chrome. Its colours read the modelers' roles (`--modeler-text`, `--modeler-interaction` and
their siblings), so they follow each instance's mode and contrast and never an IDE's colours. They
resolve only inside an element with `data-bpmn-theme` (the canvas container, the panel parent, or an
ancestor you mark); elsewhere they fall back to the neutral light values. Set the roles to re-skin it.

### Mode session over kernel surfaces (experimental)

`createSurfaceModeSession` from [`/kernel`](#kernel-experimental) runs the same session over surfaces
you build with `createSurface`. It is experimental like the rest of `/kernel`; `createModeSession`
and its types stay as they are. Its options are `ModeSessionOptions` with kernel factories
(`SurfaceModeFactories`): `view` returns a surface on `viewerBase`, `design` and `implement` one on
`modelerBase`. `getHandle()` and `onSurfaceCreated` give a `BpmnSurface`. Keep `mountModeTabs` and
`mode.css` from `/mode` for the tabs; `mode.css` may load beside `kernel.css`. Take `engine` from
`/kernel`'s own `detectEngine`: the root's and `/design`'s bundle their entry's dependencies too.

```ts
import {
    createSurface,
    createSurfaceModeSession,
    detectEngine,
    modelerBase,
    viewerBase,
} from "@miragon/bpmn-modeler/kernel";
import { camunda8 } from "@miragon/bpmn-modeler/features/camunda8";
import { propertiesPanel } from "@miragon/bpmn-modeler/features/properties-panel";

let unsaved = false;
const session = await createSurfaceModeSession( {
    container,
    engine: detectEngine( xml ),
    surfaces: {
        view: ( { container, theme } ) =>
            createSurface( container, { base: viewerBase, features: [], theme } ),
        implement: async ( { container, theme, mode } ) =>
            createSurface( container, {
                base: modelerBase,
                features: [ await camunda8(), propertiesPanel( { parent: panel } ) ],
                extraRoots: [ panel ],
                theme,
                mode, // a modal surface: Design↔Implement toggles live
            } ),
    },
    beforeDestroy: async () => {
        if (!unsaved) return;
        await saveMyDiagram( await session.getHandle().exportDiagram() );
        unsaved = false;
    },
    // Fires after a rebuild's import, so a change the import reports is not an edit.
    onModeChanged: ( mode, transition ) => {
        if (transition !== "toggle") unsaved = false;
    },
} );
session.onContentChanged( () => {
    unsaved = true;
} );
await session.getHandle().loadDiagram( xml );
```

- **Modal or not.** On a tagged model `implement` serves Design and Implement. Build it with
  `mode: ctx.mode` and the surface is modal: a Design↔Implement change is a live `setMode`, so
  undo, selection and the drilled-down plane survive, and the panel, the `data-bpmn-mode` attribute
  and lint follow. Build it without a mode and the session rebuilds it with `ctx.mode` set to the
  target, so you can pick different features per mode at the cost of the undo history. Prefer the
  modal surface.
- **Where the mode goes.** On a modal surface pass `ctx.mode` to `createSurface`: the surface mode
  wins over the panel's. On a surface built without a mode pass it to
  `propertiesPanel( { parent, mode } )`, or the panel shows only Design entries in Implement.
- **Narrow with `base`, not the `/mode` guards.** `isEditableSurface` and `isModelerSurface` suit
  preset handles only: they accept a kernel surface and narrow it to `never`. Use
  `surface.base === "modeler"` for an editing surface and `"setMode" in surface` for a modal one.
- **Accessor settings.** A rebuild builds a new surface, so a setting made through an accessor such
  as `elementTemplatesOf(surface)?.setHidden(...)` is gone. Apply it again in `onSurfaceCreated`.
- **Your save.** A kernel surface has no `onContentSaved`, so the session has no pending save to
  deliver before a rebuild. `beforeDestroy` takes no arguments and runs on every rebuild, edited or
  not: save there only when the outgoing surface has unsaved edits. Set a flag in
  `session.onContentChanged`, clear it after your save and in `onModeChanged` for any transition but
  `"toggle"`, which fires after the rebuilt surface's import (`onSurfaceCreated` fires before it).
  In `beforeDestroy`, `session.getHandle()` is still the outgoing surface and the panel's pending
  input is already applied.

## Lint

`@miragon/bpmn-modeler/lint` is the injectable lint stack (`bpmn-js-bpmnlint`,
`bpmnlint`, the rule plugin, and its CSS). The package never imports it — a host that wants linting
imports this subpath and hands the namespace to
`options.linting.module` (see [Linting tiers](#linting-tiers)). That injection is what keeps the
stack out of a `linting: false` consumer's bundle in every bundling mode.

```ts
import { createModeler } from "@miragon/bpmn-modeler";
import "@miragon/bpmn-modeler/styles.css"; // includes the lint chrome CSS

// Static import — the stack ships in your main chunk:
import * as lint from "@miragon/bpmn-modeler/lint";

await createModeler( container, {
    engine,
    propertiesPanel: { parent },
    linting: { module: lint }
} );

// …or dynamic — the bundler keeps it a separate lazily-fetched chunk:
await createModeler( container, {
    engine,
    propertiesPanel: { parent },
    linting: { module: await import("@miragon/bpmn-modeler/lint") },
} );
```

`createLintModule` matches the public `LintModule` interface.
`createElementIdConvention(options?)` builds the convention of the rule
`@miragon/rules/element-id-naming` for `setElementIdSettings({ convention })`:
its Miragon defaults, or the options a `.bpmnlintrc` gives the rule. Until
one is handed in, a modeler or designer created with the `/lint` module follows
the rule's Miragon defaults; without the module, an ID generated from a name
starts with the element's type in camelCase. The lint chrome's CSS is not code-split — it always lands in
`@miragon/bpmn-modeler/styles.css` (and, for a design-only page, in
`@miragon/bpmn-modeler/design.css`), which every consumer already loads — so importing the subpath
brings no extra stylesheet wiring.

## Plugins

`@miragon/bpmn-modeler/plugins` loads bpmn-js plugins at runtime in the format of
[Camunda Modeler plugins](https://github.com/camunda/camunda-modeler-plugin-helpers): a classic
script that pushes `{ type, plugin }` onto `window.plugins`, plus an optional stylesheet. Like
`/lint`, it is a separate subpath, so a consumer without plugins never bundles the loader.

```ts
import { createModeler } from "@miragon/bpmn-modeler";

const { buildWithPluginsOrWithout, loadPlugins } = await import("@miragon/bpmn-modeler/plugins");
const plugins = await loadPlugins( [ { name: "resize-tasks", scriptUrl, styleUrl } ] );
// plugins.failures and plugins.ignored say what was left out and why.

const modeler = await buildWithPluginsOrWithout(
    plugins,
    engine,
    ( modules ) => createModeler( container, { engine, propertiesPanel: { parent }, ...modules } ),
    ( error ) => console.warn( "opened without plugins", error ),
);
```

`loadPlugins` runs one script at a time, attributes what each registers, restores
`window.plugins`, and reports a failing plugin without stopping the others. `modulesFor(engine)`
maps registrations to engines: `bpmn.modeler.*` applies to every engine, `bpmn.platform.modeler.*`
to `"c7"` and `bpmn.cloud.modeler.*` to `"c8"`, for `additionalModules` and `moddleExtension`;
anything else (such as a `client` React extension) is listed in `ignored`.
`buildWithPluginsOrWithout` builds with those modules and, when that build throws or rejects, calls
the callback and builds again without them, so a broken plugin never keeps a diagram from opening.

The package decides no trust: plugin code runs with the page's full authority. Load only scripts
the user or you approved, from a source you control.

## Kernel (experimental)

`@miragon/bpmn-modeler/kernel` is the kernel the presets build on: `createSurface` puts a bpmn-js
base and the features you list together, and nothing else. It is **experimental**: any export of
`/kernel`, and any rule in `kernel.css`, may change in a minor release, and the changelog is the
only place a change is announced. Pin the minor version (`"~1.13.0"`, not `"^1.13.0"`) when you
use it. The presets above keep semver.

```ts
import { createSurface, viewerBase } from "@miragon/bpmn-modeler/kernel";
import "@miragon/bpmn-modeler/kernel.css";

const surface = await createSurface(document.querySelector("#canvas")!, {
    base: viewerBase,
    features: [],
    theme: "automatic",
});
await surface.loadDiagram(xml);
```

- **Base.** `viewerBase` and `modelerBase` import bpmn-js's `NavigatedViewer` and `Modeler` when
  `createSurface` calls them, from this package's own bpmn-js, so you do not install bpmn-js. A
  bundler that drops unused exports keeps the `Modeler` out of a client that imports only
  `viewerBase`. A `modelerBase` surface has `newDiagram`; one built with a `mode`
  (`"design"`/`"implement"`) also has `setMode` and `getMode`.
- **Features.** A feature is a `BpmnFeature`: an `id`, didi `modules`, and optional
  `moddleExtensions`, bpmn-js `config` and `requires`. `features` merge in list order; a feature
  may also be a promise of one.
- **DI names.** A feature's module may inject the kernel's names, exported as constants:
  `SURFACE_ROOTS` (the canvas container, then `extraRoots`), `SURFACE_MODE_SERVICE` (only on a
  surface built with a `mode`) with the `SURFACE_MODE_CHANGED` event, and two slots a feature
  fills: `DIAGRAM_TEMPLATE` (the XML `newDiagram` opens) and `DEBOUNCE_INPUT`. `DIAGRAM_PATCHED`
  names the event a patching `reloadDiagram` fires in place of `import.done`. A properties panel
  that fills `DEBOUNCE_INPUT` must provide a `FlushableDebounceInput`: the surface's
  `hasPendingInput()` and `flushPendingInput()` call its `hasPending()` and `flush()`, and every
  import calls its `cancel()` before it clears the diagram; a patch does not. With the optional `focusedField()`,
  `readField()`, `openPopup()` and `writeField()`, `reloadDiagram` puts the focused field's input
  back into the same field of the element with the same id once the panel drew it again, where it
  waits in the debounce like a key; `hasPendingInput()` is `true` until then. A flush puts it
  back at once into a field the panel drew again; before the panel drew it, the flush drops it
  with a warning. A field `readField()` reads as `hidden`, drawn inside a part the panel opens
  again on its own such as a collapsed list item, is waited for; a flush writes into it. `reloadDiagram` warns for each value it drops: input of other fields, of a removed
  element, or of a field the new revision changed. The kernel does not flush on its own, so for a save call `surface.flushPendingInput()`
  before `exportDiagram()`. With the stock panel's plain debounce those calls report nothing pending
  and the last keystrokes are lost; a slot without `cancel()` lets the panel apply input to the
  elements an import removes.
- **Stylesheet.** `kernel.css` holds the bpmn-js diagram and font, the canvas corners' islands
  and the dark diagram colours. Load it instead of `styles.css`, `viewer.css` or `design.css`, never together
  with one of them: they carry the same rules. `mode.css` may load beside it for the mode strip.
  It references the bpmn font's legacy `.eot` and
  `.svg` files, which Vite and webpack 5 (with `css-loader`) bundle by default; esbuild needs file
  loaders for them (`loader: { ".eot": "file", ".svg": "file" }`).
- **Types.** `/kernel` exports the surface, option and feature types. Types the root entry already
  publishes, such as `ThemeMode` or `CoreModelerServices`, stay there. `detectEngine` and
  `DetectedEngine` are the exception: `/kernel` exports its own experimental copies, so a kernel
  client detects the engine without loading the root entry.
- **Mode session.** `createSurfaceModeSession` switches kernel surfaces between View, Design and
  Implement: see [Mode session over kernel surfaces](#mode-session-over-kernel-surfaces-experimental).

A feature you write yourself against `diagram-js/lib/*` needs `diagram-js` installed in your
project, because this package's copy may not be reachable from your code. Install the version this
package pins (see its `package.json`): in a nested install yours is a second copy beside the one
bpmn-js uses, so a different version can break modules that both copies share.

### Features (experimental)

The presets' features are published one per subpath, `@miragon/bpmn-modeler/features/<name>`, under
the same experimental rule as `/kernel`. Each exports its factory, which returns a `BpmnFeature`
(or a promise of one) for `features`, and, where a host talks to the feature, an accessor named
`<feature>Of(surface)` that returns `undefined` on a surface built without it. There is no barrel:
import each feature you list, and the others stay out of your bundle.

```ts
import { createSurface, modelerBase } from "@miragon/bpmn-modeler/kernel";
import { camunda8 } from "@miragon/bpmn-modeler/features/camunda8";
import { propertiesPanel } from "@miragon/bpmn-modeler/features/properties-panel";
import { layout, layoutOf } from "@miragon/bpmn-modeler/features/layout";
import { minimap } from "@miragon/bpmn-modeler/features/minimap";
import "@miragon/bpmn-modeler/kernel.css";
import "@miragon/bpmn-modeler/features/camunda8.css";
import "@miragon/bpmn-modeler/features/properties-panel.css";
import "@miragon/bpmn-modeler/features/minimap.css";

const surface = await createSurface(canvas, {
    base: modelerBase,
    features: [await camunda8(), propertiesPanel({ parent: panel }), layout(), minimap()],
    extraRoots: [panel],
    mode: "implement",
});
await surface.newDiagram();
await layoutOf(surface)?.formatDiagram();
```

Without a mode, on `propertiesPanel({ mode })` or on `createSurface`, the properties panel shows
only the engine-neutral Design groups, even next to an engine feature.

| Subpath (`features/…`) | Factory | Accessor and types | Needs | Sheet |
| --- | --- | --- | --- | --- |
| `camunda7`, `camunda8` | `camunda7(options?)`, `camunda8(options?)`, async | `EngineFeatureOptions` | modeler base | yes |
| `properties-panel` | `propertiesPanel({ parent, feelPopupContainer?, mode? })` | `PropertiesPanelFeatureOptions`, `EditableSurfaceMode` (kernel) | an engine feature or `neutral-panel` | yes |
| `neutral-panel` | `neutralPanel()`, the panel of a surface without an engine | | `properties-panel` for its parent | yes |
| `element-templates` | `elementTemplates(engine)`, async | `elementTemplatesOf`, `ElementTemplatesAccessor`, `Engine` (root), `ElementTemplateRef` (root) | the matching engine feature (`camunda7` for `"c7"`, `camunda8` for `"c8"`), `properties-panel` | yes |
| `definition-search` | `definitionSearch(port)` | `DefinitionSearchPort` (root), `DefinitionSearchQuery` (root), `WorkspaceDefinition` (root) | a panel | yes |
| `create-append-anything` | `createAppendAnything()` | | modeler base | no |
| `append-menu` | `appendMenu()` | `appendMenuOf`, `AppendMenuAccessor` | `create-append-anything` | yes |
| `clipboard` | `clipboard({ bridge, text? })` | `ClipboardOptions` (root), `ClipboardBridge` (root) | `native-copy-paste` | no |
| `native-copy-paste` | `nativeCopyPaste()` | | modeler base | no |
| `code-link` | `codeLink(port)` | `codeLinkOf`, `CodeLinkAccessor`, `CodeLinkPort`, `ImplementationKind`, `ImplementationEntry` | modeler base | no |
| `model-navigation` | `modelNavigation(port)` | `ModelNavigationPort` (root), `ModelReference` (root), `FormPreviewPort` (root) | modeler base | yes |
| `readonly-model-navigation` | `readonlyModelNavigation(port)` | `ModelNavigationPort` (root), `ModelReference` (root), `FormPreviewPort` (root) | viewer base | yes |
| `element-ids` | `elementIds()` | `elementIdsOf`, `ElementIdsAccessor`, `ElementIdOptions` (root), `ElementIdProposals` (root) | modeler base | yes |
| `layout` | `layout()` | `layoutOf`, `LayoutAccessor`, `LayoutOutcome` (root), `CleanupOutcome` (root) | modeler base | no |
| `align-to-origin` | `alignToOrigin()` | `alignToOriginOf`, `AlignToOriginAccessor` | modeler base | no |
| `transaction-boundaries` | `transactionBoundaries()`, async, Camunda 7 only | `transactionBoundariesOf`, `TransactionBoundariesAccessor` | modeler base | yes |
| `token-simulation` | `tokenSimulation()` | | modeler base | yes |
| `readonly-token-simulation` | `readonlyTokenSimulation()` | | viewer base | yes |
| `minimap` | `minimap({ open? })` | `MinimapFeatureOptions` | either base | yes |
| `outline` | `outline()`, selection and hover outlines | | viewer base (a modeler has them) | no |
| `outside-change-marks` | `outsideChangeMarks()`, marks what a `reloadDiagram` text created or changed | | modeler base | yes |
| `peer-presence` | `peerPresence()`, outlines what others select or edit, draws their pointers and reports what the user selects and points at | `peerPresenceOf`, `PeerPresenceAccessor`, `Peer`, `PeerUser`, `CanvasPresence` | either base | yes |
| `grid` | `grid()` | | either base | no |
| `copy-as-image` | `copyAsImage()` | | modeler base | no |
| `drilldown-fit` | `drilldownFit()`, fits a sub-process the first time you open it | | either base | no |
| `executable-fix` | `executableFix()` | | modeler base | no |
| `flow-navigation` | `flowNavigation()` | | modeler base | no |
| `i18n` | `i18n()`, the translator with this package's extra strings | | either base | no |
| `popup-menu-annotations` | `popupMenuAnnotations()` | | modeler base | no |

- **Needs.** `createSurface` checks only the DI names a feature declares in `requires`, and fails
  when no listed feature provides one. It rejects `properties-panel` without an engine feature or
  `neutral-panel`; `neutral-panel` without `properties-panel`; `element-templates` without
  `properties-panel`, on `neutral-panel` or without the matching engine feature;
  `definition-search` without a panel; `append-menu` without `create-append-anything`; and
  `clipboard` without `native-copy-paste`. Two needs stay unchecked: the base (a feature on the
  wrong base fails, if at all, only when bpmn-js finds no provider for a service it injects) and
  `transaction-boundaries` on Camunda 7 (it builds without `camunda7`).
- **Types.** The rest of a row's types come from its entry. Types marked (root) come from
  `@miragon/bpmn-modeler`, under semver; (kernel) ones from `@miragon/bpmn-modeler/kernel`.
- **Stylesheets.** A sheet is `@miragon/bpmn-modeler/features/<name>.css`. Load `kernel.css` first,
  then one sheet per feature that has one; the features marked "no" carry no rules of their own.
  Never load them together with `styles.css`, `viewer.css` or `design.css`. A feature sheet may
  change in a minor release with its entry. For now some rules sit in other sheets: the dark grid
  and transaction-boundary colours come with `kernel.css`, while the wider popups of the create,
  append and replace menus and the light transaction-boundary colour are only in `styles.css`, so
  a kernel client gets bpmn-js's defaults for them.
- **DOM containment.** A feature renders only into the canvas container and the roots you pass
  in `extraRoots`. Like bpmn-js popup menus, the append menu is `position: fixed` inside the
  canvas container, so a `transform`, `filter` or `contain` on an ancestor of the container
  re-anchors it.
- **Template chooser.** The element template chooser covers the canvas's `.bjs-container` only, so
  that element must stay positioned (bpmn-js sets `position: relative` on it).
- **Not published yet.** Linting, inline scripting and template unlinking have no feature entry; use
  the presets for them.

## Caveats

- **bpmn.io watermark.** bpmn-js renders the bpmn.io logo. Per the bpmn.io license you must keep it
  visible unless you hold a commercial
  [bpmn.io license](https://bpmn.io/license/). Do not hide it in CSS.
- **Locale is page-global.** The underlying i18n instance is a singleton, so
  `options.locale` sets the language for the whole page, not per instance. With several modelers on
  one page, the last `locale` wins. (A documented `0.1.0`
  limitation.)
- **Undo history does not survive an instance switch.** `captureViewState` /
  `applyViewState` carry the plane, viewbox, and selection across a
  `destroy()` + create, but the bpmn-js command stack belongs to the destroyed instance — the new
  instance starts with an empty undo history. Only the view state is preserved, not the edit
  history.
- **Yarn Berry installs.** This package pins its dependencies exactly, but some upstream packages
  declare the same libraries with caret ranges (bpmn-js → `diagram-js` and `bpmn-moddle`,
  `@bpmn-io/diagram-js-ui` → `preact`). Yarn 2+ resolves each range to the newest matching
  version, so once upstream publishes a release newer than this package's pin, a second copy is
  nested under the upstream package and the modeler splits across two versions. npm and pnpm
  reuse the pinned version. With Yarn, pin the three in your root `package.json`:

  ```json
  {
      "resolutions": {
          "diagram-js": "<pin from @miragon/bpmn-modeler>",
          "bpmn-moddle": "<pin from @miragon/bpmn-modeler>",
          "preact": "<pin from @miragon/bpmn-modeler>"
      }
  }
  ```

  Print the pins of the installed version with:

  ```sh
  node -p 'const { dependencies: d } = require("@miragon/bpmn-modeler/package.json"); JSON.stringify({ "diagram-js": d["diagram-js"], "bpmn-moddle": d["bpmn-moddle"], preact: d.preact }, null, 4)'
  ```

  Update them whenever you upgrade `@miragon/bpmn-modeler`. `yarn why diagram-js` should list a
  single version.
- **Bundler dedupe.** The modeler and its plugins must share single copies of
  `preact`, the bpmn-js / diagram-js / moddle core, and the properties-panel / CodeMirror
  stack. A stale lockfile or a linked workspace can still leave two copies on disk. If you
  build with Vite, add these to `resolve.dedupe`:

  ```ts
  resolve: {
      dedupe: [
          "preact",
          "bpmn-js",
          "diagram-js",
          "bpmn-moddle",
          "moddle",
          "bpmn-js-create-append-anything",
          "@bpmn-io/properties-panel",
          "@codemirror/state",
          "@codemirror/view",
          "@codemirror/language",
          "@codemirror/autocomplete",
          "@codemirror/commands",
          "@codemirror/lint",
          "@codemirror/search",
          "@lezer/common",
          "@lezer/highlight",
          "@lezer/lr",
      ],
  }
  ```

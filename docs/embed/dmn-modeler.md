# @miragon/dmn-modeler

The reference for developers who embed the DMN modeler of the Miragon BPMN Modeler in their own web app. `@miragon/dmn-modeler` is built on [dmn-js](https://github.com/bpmn-io/dmn-js): one `createModeler(container, options)` call stands up a modeler with the decision requirements diagram, decision tables, literal expressions, a properties panel and a decision simulation.

## Install

```sh
npm install @miragon/dmn-modeler
```

The dmn-js stack (`dmn-js`, `diagram-js`, `dmn-js-properties-panel` and others) ships as regular `dependencies`, so one install pulls everything the modeler needs.

## Usage

```ts
import { createModeler } from "@miragon/dmn-modeler";
// The stock dmn-js component styles (needed to render at all):
import "@miragon/dmn-modeler/styles.css";

const canvas = document.querySelector( "#canvas" )!;
const panel = document.querySelector( "#properties" )!;

const modeler = await createModeler( canvas, {
    propertiesPanel: { parent: panel },
} );

await modeler.loadDiagram( existingDmnXml );
const xml = await modeler.exportDiagram();
```

## Theming

Theming is **per-instance** and needs no extra `<link>`: importing
`@miragon/dmn-modeler/styles.css` (above) already ships both looks. The modeler toggles a
`data-dmn-theme="light" | "dark"` attribute on its container and properties-panel parent, and the
dark rules are scoped under
`[data-dmn-theme="dark"]`, so two modelers on one page can hold different themes.
`theme` defaults to `"automatic"` (follows `prefers-color-scheme` live); pass
`theme: "light"` / `"dark"` to pin one, or call `modeler.setTheme(...)` later.

```ts
const modeler = await createModeler( canvas, {
    propertiesPanel: { parent: panel },
    theme: "automatic", // "automatic" (default) | "light" | "dark"
} );
```

The DRD canvas draws from the same semantic custom properties as the BPMN modeler's, set on
`[data-dmn-theme]` (see the BPMN modeler's [Theming](./bpmn-modeler.md#theming)); its dark colours
never follow an IDE's. The properties panel, the decision table and the literal expression
read them too. The dark sheets no longer paint the page or a `.properties-panel-parent`
border; style your own page around the modeler.

**Legacy `#theme-link` fallback.** If you still link a theme stylesheet tagged
`id="theme-link"`, the modeler keeps swapping its href between
`@miragon/dmn-modeler/light-theme.css` and `.../dark-theme.css` as before — a permanent, page-global
compatibility path. It is optional; a missing
`#theme-link` is a silent no-op. Because it is page-global, it cannot express per-instance themes —
prefer the attribute mechanism (i.e. just `styles.css`).
The two theme sheets reference the dmn font's legacy `.eot` and `.svg` files beside them, which
Vite and webpack 5 (with `css-loader`) bundle by default; esbuild needs file loaders for them
(`loader: { ".eot": "file", ".svg": "file" }`).

> Caveat: setting `data-dmn-theme` on a page **root** element (`<html>`) themes
> everything below it. Mixing that with two instances that hold _different_
> per-instance themes would let the root value leak; a single-instance page or
> one that never sets the root attribute is unaffected.

## Locale

The dmn-js UI is translated through the shared
[`@miragon/bpmn-modeler-i18n`](https://www.npmjs.com/package/@miragon/bpmn-modeler-i18n)
dictionaries. Pass an initial `locale` to `createModeler`, or switch it live with
`setLocale(...)`:

```ts
const modeler = await createModeler( canvas, {
    propertiesPanel: { parent: panel },
    locale: "de", // any locale the shared library ships; unknown codes fall back to "en"
} );

await modeler.setLocale( "en" ); // re-translate live
```

The locale is **page-global** — the i18n instance is a singleton, so `locale` /
`setLocale` set the language for every modeler on the page (there is no per-instance locale).
Switching a running modeler re-opens its active view so the already rendered labels re-translate;
that resets the view's undo history and re-fires `onViewChanged` (the DRD viewbox is preserved).
`setLocale` is a no-op when the resolved locale is unchanged.

## Views

A loaded document exposes its views (`getViews`), the active view (`getActiveView`), and lets you
switch between them (`openView`). Each view is a DRD, decision table, literal expression, or boxed
expression editor.

```ts
const views = modeler.getViews();
await modeler.openView( views.find( ( v ) => v.type === "decisionTable" )! );
```

A decision's view leads back to the DRD through one button at its top left, flush with the table:
**View DRD:** and the definitions' name. Activating it opens the DRD with the decision selected. It
replaces dmn-js's own **View DRD** button, and the DRD's definitions box is gone: with nothing selected, the
properties panel shows the definitions' name and ID. To bring dmn-js's button back to a view, pass
`{ viewDrd: [ "type", ViewDrd ] }` in that view's `additionalModules`, with the `ViewDrd` of that
view's library (`dmn-js` installs them):

| `additionalModules` key | `ViewDrd` from                                            | Drawn in                |
| ----------------------- | --------------------------------------------------------- | ----------------------- |
| `decisionTable`         | `dmn-js-decision-table/lib/features/view-drd/ViewDrd`     | the `table.before` slot |
| `literalExpression`     | `dmn-js-literal-expression/lib/features/view-drd/ViewDrd` | the `viewer` slot       |
| `boxedExpression`       | `dmn-js-boxed-expression/lib/features/view-drd/ViewDrd`   | the `viewer` slot       |

Adding the library's own view-drd module does not bring it back: the modeler's override wins.

`loadDiagram` keeps the open view when the text changed outside the modeler (a text editor, Git, an
agent writing the file): a decision's table stays open while the new text still holds the decision,
matched by its id. Otherwise the first view opens, the DRD when the document has one.

An open DRD search stays open across `loadDiagram`, with its query and the focus, so the next key
still goes into the search. It searches the new diagram again and keeps the result the user moved
to while it is still found; Escape returns to the selection from before the search, as far as it
still exists. Nothing is warned: a search changes nothing.

## Simulation

The DRD and the decision tables can be simulated with
[`@emaarco/dmn-js-simulation`](https://www.npmjs.com/package/@emaarco/dmn-js-simulation). The
simulation is off until the user clicks **Simulate** at the bottom left of the view, or presses
`T` on the DRD canvas while the keyboard is bound. It then grows out of the button as one row: a
decision table's inputs, its result and the rule that produced it, or the DRD's input data. It
evaluates as the user types, with no Run button; **Stop** or Escape in the row switches it off. In
the DRD every fired decision carries its result as a badge. The state carries across the views.
Simulate is hidden in a literal or boxed expression and in a DRD without a decision and input data.

The corner sits in the element you pass to `createModeler`. If that element has no position of
its own once it is in the page, the modeler sets `position: relative` on it while it lives. It also
sets `--modeler-bottom-left-height` there, the corner's height, so a decision table's last rule
scrolls clear of it.

The modeler sets every `--dmn-sim-*` variable of the library on its instance roots, from the
semantic properties (`--modeler-*`). A `--dmn-sim-*` value on `:root` therefore no longer reaches
the simulation: set it on the container, or set the semantic properties.

## Saving typed input

The properties panel and the table editors debounce typed input, so a value typed a moment ago is
not in the document yet. Call `flushPendingInput()` before you export for a save;
`hasPendingInput()` says whether anything waits.

```ts
modeler.flushPendingInput();
const xml = await modeler.exportDiagram();
```

## Escape hatch

`modeler.getService(name)` reaches into the **active** dmn-js viewer's dependency-injection graph by
service name. The names and returned shapes are **not** covered by this facade's API and may change
without a major bump — prefer a typed option or method where one exists.

```ts
const eventBus = modeler.getService( "eventBus" );
```

## Caveats

- **bpmn.io watermark.** dmn-js renders the bpmn.io logo. Per the bpmn.io license you must keep it
  visible unless you hold a commercial
  [bpmn.io license](https://bpmn.io/license/). Do not hide it in CSS.
- **Locale is page-global** in this release (the i18n instance is a singleton); theming is
  per-instance via the `data-dmn-theme` attribute (see
  [Theming](#theming)).
- **Yarn Berry installs.** This package pins `diagram-js` exactly, but the dmn-js packages
  declare it with caret ranges. Yarn 2+ resolves each range to the newest matching version, so
  once diagram-js publishes a release newer than this package's pin, a second copy is nested
  under dmn-js and the modeler splits across two versions. npm and pnpm reuse the pinned
  version. With Yarn, pin it in your root `package.json` to the version that
  `node_modules/@miragon/dmn-modeler/package.json` declares, and update it whenever you upgrade
  `@miragon/dmn-modeler`:

    ```json
    {
        "resolutions": {
            "diagram-js": "<pin from @miragon/dmn-modeler>"
        }
    }
    ```

- **Bundler dedupe.** The modeler and its plugins must share single copies of
  `inferno` and the properties-panel / CodeMirror stack. If you build with Vite, add these to
  `resolve.dedupe`:

    ```ts
    resolve: {
        dedupe: [
            "inferno",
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

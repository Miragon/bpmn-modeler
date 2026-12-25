# DMN modeler

- Status: accepted
- Last reviewed: 2026-12-25

## Context

The embeddable DMN editor and the IDE webview need the same actively maintained
modeling stack. A private Query/Command application cannot serve as a browser API,
and the dmn-js stack has different dependencies and release needs from BPMN.
Embedding also needs themes that do not affect neighboring instances and a clear
contract for changing language.

## Decision

### Package and API

`@miragon/dmn-modeler` lives in `packages/dmn-modeler`. Its asynchronous
`createModeler` factory, `DmnModelerOptions` and `DmnModelerHandle` are the public
contract; the thin `apps/dmn-webview` bootstrap owns private host messaging, settings
and document adaptation. Dependency direction and the public/private boundary are in
[package boundaries](architecture-and-hosts.md#package-boundaries). The DMN diff is in
[Diff](diff.md#dmn-diff).

Externalize dmn-js, diagram-js, the DMN properties panel, Camunda moddle, simulation
and upstream primitives as declared dependencies; inline only the private
`modeler-types`, `modeler-browser`, `bpmn-diff` and `bpmn-i18n-extras` libraries (`bpmn-diff` for the
`DiffCounts` and `DiffCategory` types the diff marks expose). A separate package keeps dmn-js
installation weight out of BPMN-only consumers and allows its own release cadence;
publishing the webview or folding DMN into the BPMN package would defeat both. Both
the IDE webview and npm consumers use one composition, so features land once while
the public facade stays a compatibility commitment. Consumers must resolve the
externalized stack's browser modules through a bundler; bare Node ESM execution is not
promised.

The handle follows the BPMN surfaces' [lifecycle contract](bpmn-modeler.md#mode-session-and-lifecycle):
teardown composes the shared `DisposableStore` and `MutableDisposable`, `destroy()` is
idempotent, and afterwards every member throws `NoModelerError` (async members reject
with it) except `setTheme`, which no-ops.

**Re-import.** An outside write re-imports through `loadDiagram`. dmn-js's `importXML`
opens the view whose element id the new document still holds, and otherwise the first
view, so the handle adds no restore of its own. `reimport.browser.spec.ts` pins this
against real dmn-js, so an upgrade that drops it fails there. The IDE webview and the
Orca plugin rely on it instead of restoring the view themselves.

**Pending input.** The DRD properties panel's `debounceInput` is the flushable one from
`modeler-types` (the panel library's 600 ms delay), and the decision-table,
literal-expression and boxed-expression views share a second instance (dmn-js's 300 ms
delay), so annotations, names, descriptions and simple-mode popups are flushed too. The
modeler holds both instances rather than reading them from the active viewer, and the
handle reaches them through the public `hasPendingInput()` and `flushPendingInput()`,
which the IDE webview's flush and the Orca plugin's save use before they export. dmn-js
clears the view it leaves before it opens the next one, and a value applied after that
throws while re-rendering and schedules no sync. So each of the three views flushes the
shared instance on its own clear event (`table.clear`, `viewer.clear`) ahead of its own
listeners; this covers dmn-js's own "View DRD" button, which bypasses the handle. A
value that fails there goes to `onWarning` rather than out of `clear()`, which would
abort the view switch or the import. The cost is a listener tied to dmn-js event names;
`viewEditorInput.spec.ts` fails if an upgrade renames one. The DRD panel is left out:
its fields commit an edit on blur
([properties panel](bpmn-modeler-features.md#properties-panel)).

**One named way back instead of dmn-js's.** A decision table, literal expression or boxed
expression view shows one button at its top left, flush with the table's left edge: "View DRD:
<definitions' name>". Going back flushes pending input, selects the decision in the DRD and
focuses its canvas. Not breadcrumbs: DMN has no nesting beyond DRD and decision, and the decision's
name already heads the table right below. The facade draws the button as plain DOM beside the open
view's container, inside the client's own container; inside it, dmn-js's re-render on reopening
the view (`setLocale`) would drop it. dmn-js's "View DRD" button and the DRD's definitions box go
through DI overrides, not CSS: the `viewDrd` service becomes `null`, the definitions view a stub
that keeps the `update()` `DrdUpdater` calls after every property change. The definitions' name
and id are edited in the panel, which shows the DRD's root when nothing is selected. Rejected:
restyling dmn-js's own button (it cannot name the DRD and sits in each view's own slot) and a
button drawn by each host (three copies, and the npm package would keep "View DRD"). Cost: a
dmn-js upgrade that renames these services brings its chrome back, which
`viewDrdButton.browser.spec.ts` catches; a consumer who wants dmn-js's button back redeclares
`viewDrd: ["type", ViewDrd]` in its `additionalModules`, since re-adding the vendor module is a
no-op once loaded. The DMN diff keeps its own "View DRD".

**Simulation.** One canvas corner on the element the client hands over serves every view, not one
per view: the decision table has no diagram-js canvas and scrolls, and `@emaarco/dmn-js-simulation`
renders only the shown view into the bar we hand it, keeping its state per modeler. Our button
switches the library's own service and follows its `dmnSimulation.toggle` and
`dmnSimulation.availability` events, so whether a view can be simulated stays the library's answer.
The corner needs a positioned element: the facade sets `position: relative` inline on a static one
once it is in the page, and removes it on destroy; a rule would land on `:root` in the legacy
sheets. It also sets the corner's height there as `--modeler-bottom-left-height`, so the table's
last rule scrolls clear of a wrapped row, and reads the DRD's view island width into
`--modeler-view-island-width`. In the table the corner sits at `z-index: 5`, below dmn-js's context
menu and dropdowns, and leaves room for the bpmn.io logo. The package sets every `--dmn-sim-*` from
the roles on the instance roots, because the corner sits outside dmn-js's `.bio-theme-parent`,
where the library would fall back to its light literals. The cost: a consumer's `--dmn-sim-*` on
`:root` no longer reaches the simulation, the client's element carries our inline styles, and the
neutral look changes with 0.6's one-row layout. Badges stay where the library draws them.

**An open DRD search pad across an import.** dmn-js clears the DRD and imports into the same
viewer, and diagram-js keeps an open search pad across the clear with results and an Escape restore
that point into the cleared diagram. A DRD module holds the pad at the first clear of an import,
since dmn-js clears the viewer once to leave the view and again to open it, and refreshes it at the
DRD's `import.done` with the BPMN kernel's rule
([search pad across a re-import](editing-across-reimport.md#search-pad-across-a-re-import)), shared
through `libs/modeler-browser`. dmn-js detaches the viewer while it imports, so the refresh gives
the query back the focus it had. Unlike the BPMN `loadDiagram`, the DRD refreshes after every
import: the facade has no `reloadDiagram`, and its `loadDiagram` carries the open view across an
outside change. Cost: a shape change of the SearchPad is reported once per import as a warning and
leaves the pad as before.

Enforcement: [architecture tests](../../packages/dmn-modeler/src/architecture.spec.ts)
(boundaries and theme isolation), [declaration checks](../../packages/dmn-modeler/scripts/check-dts.mjs)
(no private protocol symbols, dmn-js imports or declarations of the internal diff
viewer in public declarations) and
[external dependency checks](../../packages/dmn-modeler/scripts/check-externals.mjs).
Version alignment and the bundled consumer smoke test follow
[Release and publishing](release-and-publishing.md). Its folders follow the
[DMN modeler package layout](workspace-layouts.md#dmn-modeler-package-layout).

### Themes

Each instance controls `data-dmn-theme="light" | "dark"` on its container and
properties-panel parent; `theme` and `setTheme()` are active API and the default
`automatic` follows `prefers-color-scheme`. A distinct attribute from BPMN keeps both
packages' styles independent on mixed pages. One authored scoped dark stylesheet joins
the upstream light base in `themes.css` (emitted as `@miragon/dmn-modeler/styles.css`);
the unscoped legacy light/dark sheets are derived from it by stripping the scope. The
controller still mirrors a legacy `#theme-link` when present. The canvas container is
the `feelPopupContainer`, so the FEEL popup stays inside the theme scope.

The theme controller is the one BPMN uses, shared through `modeler-browser` with the
attribute names as parameters, so a theme fix lands in both packages; `DmnThemeMode`
aliases `SurfaceThemeMode` and `publicApi.spec.ts` pins it. Contrast and the neutral
roles follow BPMN's rules: `data-dmn-contrast="high"` from the `contrast` option and
`setContrast()`, `DmnContrastMode` aliasing `SurfaceContrast`, and the shared
`--modeler-*` roles on `[data-dmn-theme]`
([BPMN modeler](bpmn-modeler-features.md#themes-and-locale)). The DRD canvas follows
BPMN's canvas rules there: the shared `libraryCanvas.css` mapping, dark paint recoloured by
value in CSS, an export identical in every mode, and no `--vscode-*` colour. Its palette,
context pad, popups and search follow BPMN's chrome: the island and `libraryChrome.css` name
the DRD next to the BPMN canvas in the same selector lists, and the definitions box sits beside
the palette until it moves into the panel. The DRD mounts BPMN's view island without the minimap
([Canvas corners](canvas-corners.md)), built anew with each DRD view and torn down with its
listeners when the view changes. The cost: the published package's DRD palette and
popups change shape, and the definitions box overrides dmn-js's 80px and 130px offsets until it
moves into the panel.

The properties panel follows BPMN's panel rules (`libraryTheme.css` and the shared dark
panel sheet). The decision table, literal and boxed expression views join the same
`--bio-*` roots in the shared `libraryTheme.css` (and the brand's `miragonLibraryTheme.css`),
so their light look stays dmn-js's and their dark one derives from the roles; the shared
sheet gains `--bio-danger-text` as a dark switch, which the BPMN modeler loads too and never
reaches. The DMN package's `dark-theme/decision-table.css` fixes what that route gets wrong,
through private switches a nested light table resets: the table's own text colour (dmn-js
reads `--table-color` but never declares it; light keeps inheriting it), the language badge,
its hover and the add-column icon, whose text sits on fills that are light greys in the
neutral dark. The FEEL syntax colours give way to the text colour under any dark ancestor,
so a light table nested in a dark instance loses them; a switch cannot fall back to
CodeMirror's own colours. The Miragon theme's `miragonDecisionTable.css` carries the brand's
table shape: rows and header on the plot without zebra stripes, a raised properties box, a
quiet index column, the cell being edited framed in the interaction colour, a badge whose
hover keeps its fill and gains an edge, menus at the `md` radius, the literal expression's
text on the plot and the diff's read-only cells in the code font. Cost: an embed that
restyled the dark table through the old `--dt-*` values now sees the role-derived ones. The package ships no page chrome any more: `dark-theme/base-layout.css` (the
dark page background, the divider and the `.properties-panel-parent[data-dmn-theme="dark"]`
border) moved to the hosts' `panelChrome.css`. That is a visible change for an embed that
relied on it, not a breaking one: the rules styled our page's classes, and BPMN made the same
cut before.

### Locale

Locale uses the same page-global translator as BPMN. Register `TranslateModule` on all
four dmn-js views (DRD, decision table, literal expression, boxed expression): the
manager rebuilds per-view module arrays, so a common option does not work. Apply
`options.locale` before the first diagram load. `setLocale()` compares resolved
locales (unknown codes fall back to English), no-ops if unchanged, and otherwise
switches the translator and reopens the active view to refresh labels, preserving the
DRD viewbox. The host pushes `LanguageQuery` after settings and on every language
change. Translation harvesting covers dmn-js through the shared recorder and the local
i18n overlay, which supplies missing modeler strings without replacing the shared
translation package.

## Alternatives and consequences

- Inlining `bpmn-diff` for two types ties the package's release line to every change
  under `libs/bpmn-diff`, though the bundle carries none of its code. Moving the types
  to `modeler-types` would end that. Nothing blocks it since the DOM helpers left
  `modeler-types` (#2776); it is not done yet.

- A per-instance translator would need separate bindings for each view; page-global
  locale accepts that instances cannot have independent languages while themes stay
  independent.
- Reopening the active view is cheaper than export/re-import but resets that view's
  undo history and emits `onViewChanged`; it triggers no document edit through
  `commandStack.changed`.

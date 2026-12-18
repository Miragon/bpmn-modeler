# BPMN modeler kernel

- Status: accepted
- Last reviewed: 2026-12-18

## Context

`@miragon/bpmn-modeler` is moving to one minimal kernel. Every feature, built-in or plugin, reaches
it through one `BpmnFeature` contract (#2802). The presets (`createModeler`, `createDesigner`,
`createViewer`, `createTemplatePreview`) all build on it. Surfaces, modes and the lifecycle contract
are in [BPMN modeler](bpmn-modeler.md); the folder rules are in [Role
folders](workspace-layouts.md#modeler-package-layout).

## Decision

### One kernel

One kernel, not one per surface: `createSurface(container, { base, features, plugins?, mode?,
extraRoots?, … })` over the two-phase `KernelSurface`. #2217's three kernels and its per-surface
kernel rule are retired; the round-trip guarantee moves to the presets and the engine features.
`@miragon/bpmn-modeler/kernel` publishes it `@experimental` ([Experimental
exports](release-and-publishing.md#experimental-exports)) with the surface, option and feature
types, the DI names below and two base loaders. Types the root entry publishes stay there, so one
declaration is never experimental in one entry and semver in another. Plugin loading
(`loadPluginFeatures`) is held back ([add-ons](bpmn-plugins.md#ownership)).

Each factory file is published as its own experimental `@miragon/bpmn-modeler/features/<kebab>`
entry (`src/features/<kebab>.ts`) with its accessor and the option and port types the root does not
publish, and its sheet, if it has one, as `features/<kebab>.css`. There is no barrel, so leaving a
feature out keeps it out of the bundle whatever the bundler's tree shaking. `lint` (its options
repeat the surface's mode), `inline-scripting` (#2878) and `templateUnlinking` (only Orca composes
it) are held back. The cost: the lib build has 28 more entries and takes about twice as long, and
the root and preset entries now load the same code from more, smaller chunks.

A kernel client that loads a tagged model on a modeler base without that engine's feature gets one
`onWarning` per engine (`reportMissingEngineModdle`, on by default). A viewer base never warns:
moddle keeps the engine's attributes and extension elements as generic ones, so nothing is lost. The
presets turn it off: the designer carries no engine on purpose, and the modeler's engine is the one
its host picked for the document.

`base` is `Modeler` or `NavigatedViewer`, as a value or a lazy import, so a viewer-only client
bundles no `Modeler`. `modelerBase()` and `viewerBase()` are those lazy imports over this package's
own bpmn-js, so a kernel client never installs bpmn-js or tracks our pin, and a nested install holds
one copy of diagram-js unless the client imports diagram-js for its own features. The cost is two
more experimental names, and the `Modeler` stays out of a viewer-only client only when its bundler
drops unused exports. Making bpmn-js a peer dependency was rejected: it would change the install of
every root-entry client.

A handle holds only its kind's members, so `"newDiagram" in handle` agrees with the types. Editing
surfaces with and without a `mode` share `base: "modeler"`, so mode guards narrow on `"setMode" in
handle`, not on `base`. The cost: member presence is weaker than a discriminant field; a type spec
in `kernelSurface.spec.ts` pins the narrowing.

The mode session over kernel surfaces is the experimental `createSurfaceModeSession` in `/kernel`,
not a generic `createModeSession` in `/mode` (#2217's D7). One session body serves both and decides
by members, so `/mode`'s types and every semver `.d.ts` stay byte-identical: a generic
`createModeSession` would infer the unexported preset classes, which preset callers cannot name in
their declarations, and `check-dts` bans kernel types from `mode.d.ts`. The cost: two entry points
until the kernel one moves into `/mode`, `kernel.d.ts` carries the preset handle types its
`Omit<ModeSession, …>` names, and the `/mode` guards narrow a kernel surface to `never`.

### Kernel stylesheet

`kernel.css` is a seventh published sheet: bpmn-js's diagram and font sheets, the roles with the
islands of the canvas corners, and the dark diagram overrides with the `--dt-*` palette that the feature sheets read but do not define. It
cuts only leaves `viewer.css` ships, in that order, so it never loads with a surface sheet; only
`mode.css`, the mode tabs' chrome, may load beside it. Like every sheet build outside library
mode, its build sets `base: "./"`: the default writes the font's legacy `url()`s root-relative
(`/bpmn.eot`), which a client's bundler cannot resolve. A palette copy in each feature sheet was
rejected, since it would reverse #2884 and still give no dark canvas, and so was requiring a
surface sheet, which carries other features' rules. The cost is 128 kB (53 kB gzipped, mostly the
embedded font) beside the feature sheets, and an esbuild client needs file loaders for the font's
`.eot` and `.svg`.

### Kernel DI names

**Nine kernel DI names** are all a feature gets from the package: `editingLock` (on a modeler
base only, holding the surface read-only while the page cannot read its document;
[The editing lock](editing-across-reimport.md#the-editing-lock)), `diagramTextGuard` (the import
guard, which hosts ask through `isReadableBy`), `diagramReloads` (on a modeler base only, how the
last reload drew its text; [Patching the canvas](editing-across-reimport.md#patching-the-canvas-for-a-peers-rename-or-move)), `surfaceMode` with
`surface.mode.changed` (only on a modeler base given a `mode`, so `createDesigner` keeps none),
`surfaceRoots` (the container, then `extraRoots`, known before construction so every `__init__` sees
it), `bottomLeftCorner` (the canvas corner features add their islands to), `bottomRightCorner` (the
view island features add view tools to, such as the minimap toggle), and the `debounceInput` and
optional `diagramTemplate` slots. Only the kernel provides the first seven; the guard, the reloads and the two
corners ([Canvas corners](canvas-corners.md)) are reserved and not exported, so only the package's
own code uses them for now. `/kernel` exports the names and the event as constants; `SURFACE_MODE_CHANGED` goes
beyond the four because `surfaceMode` offers only `get()`, so a feature could not follow a change
without it. The `debounceInput` slot takes a `FlushableDebounceInput`: the kernel calls its
`hasPending()` and `flush()`, and `cancel()` when an import clears the diagram
([Input across a re-import](editing-across-reimport.md#input-across-a-re-import)), so a plain debounce
breaks `hasPendingInput` and the flush before a save, and a slot without `cancel` lets an import
apply stale input. Its optional `focusedField`, `readField`, `openPopup` and `writeField` put that
input back after a re-import; a slot without all four drops it, as before. The slot carries them,
not a fifth kernel name, because the kernel looks up no feature names and the panel that fills the
slot is the only one that knows its fields. The kernel owns `data-bpmn-theme` and, with a mode, `data-bpmn-mode` on the roots.

Besides the names, a feature reaches another folder only through `kernel/`; a surface may also name
other folders' `port/` and `domain/` types. A helper that features and the kernel share, such as
`installForDiagramLifetime`, lives in `@miragon/bpmn-modeler-browser`, so publishing a feature does
not make kernel internals part of the export map.

The kernel names no feature's DI service either: it looks up only what a bpmn-js base, the
diagram-js core or its own four names provide. A host reaches a feature through a typed accessor in
the feature's `service/` (such as `layoutOf` or `lintOf`), which returns `undefined` when the
surface lacks the feature, so a host never holds the didi injector. An accessor over a library wraps
that library's helpers, which stay usable without this package; one over a feature folder takes its
DI names from that folder's `domain/`. Either way each DI name is written once in this package; the
chooser library's own `elementTemplateOffer` literal is the exception, pinned to ours by
`elementTemplateChooser.browser.spec.ts` ("lists no hidden template"). The cost is one more file per
feature, and each preset keeps its own answer for a missing feature (a lint push to a surface
without lint warns and does nothing).

The code-link accessor deep-imports a glue file and the inline-scripting accessor the library's
`/surface` entry instead of the barrels, so a client without the features keeps their modules, context pads and styles out of
its bundle. The modeler preset's script writes and script-task list call the glue directly, because
a host sends them to any modeler surface, C8 included, where the feature is never built. Two
features meet on shared vocabulary in `kernel/domain/`, which is not a kernel DI name: the engine
feature provides the optional `popupMenuAnnotationOverrides` value and the popup-menu annotations
read it.

### The two-list merge

`features` merge in list order, then `plugins`, so a plugin's provider wins and never the reverse.
Config merges plain objects key by key; any other value replaces the earlier one, and `undefined`
leaves it, so no later feature or plugin unsets a key. Moddle packages merge by prefix.

A built-in fails the surface, named by id or position, when it rejects, is malformed, misses a
`requires` name, or claims a kernel name or config key. A plugin that does any of these is dropped
and reported through `onWarning`, and so is one whose package names no prefix or URI, lists one
twice, or claims a string held by bpmn-js's own packages (`kernel/domain/moddlePackages.ts`, checked
against `bpmn-moddle`), the built-in packages left after the merge or an earlier plugin. moddle
keeps prefixes and URIs in one namespace and rejects a second package with any string in it, which
failed the surface; replacing a package breaks what its owner reads. Built-ins may replace each
other's packages, as the caller's options do. Requirements settle before packages, so a plugin
dropped for a missing name holds none; one that loses its requirement only through a moddle drop
still blocks a later plugin's package. `requires` reads only what features and the kernel provide,
so base services (`copyPaste`) are not listed. A plugin module that throws in construction still
fails the surface.

### Feature factories

Each feature folder offers a factory in `adapter/in/` that returns a `BpmnFeature` with what the
presets registered before, so putting a preset on the kernel changes no DI winner, config or moddle.
The engine features, the engine's template modules and the transaction boundaries load through a
dynamic import, so a page parses only the engine it opens; the cost is an async factory. `requires`
names what proves the dependency, so `createSurface` reports a missing feature instead of a panel
that renders nowhere: `elementTemplates` requires `propertiesPanel` and `bpmnPropertiesProvider`,
because the forked panel provides the first too, and on C7 the template provider module depends on
the engine's provider, so requiring that one would prove nothing. Where no service proves it, a
feature requires a marker: each engine feature provides `camunda7Engine` or `camunda8Engine`, which
`elementTemplates(engine)` requires, and `neutralPanel()` and `elementTemplates` require
`propertiesPanelRoot`, which only `propertiesPanel()` provides. The cost is DI values nothing
injects, which the module pins list. The base and `transactionBoundaries` on Camunda 7 stay
unchecked.

A feature renders only into the roots the client hands over (`surfaceRoots`: the canvas container
and the panel parent) and imports no host module, `@miragon/bpmn-modeler-shared` or
`@miragon/bpmn-modeler-editor-chrome`, type-only imports included. The append menu mounts in the canvas container; its panel stays `position:
fixed`, as bpmn-js's popup menus are, so it still paints over the properties panel, and a press
outside the canvas closes it without being swallowed. The template chooser covers only the
canvas's `.bjs-container`, which leaves the panel usable, so it keeps one chooser open and closes
it when the selection changes or its element leaves the diagram. `propertiesPanel()` defaults
`feelPopupContainer` to its `parent`, the presets pass the canvas container instead, and inline
scripting finds the panel only through `propertiesPanelRoot`. UI outside the editor area stays out
of scope.

### The modeler preset

`createModeler` is `createModelerFrom` over `modelerFeatures` in `composition/`, wrapped in
`BpmnModeler`. `modelerFeatures` is the three editing segments (`canvasBasics`, `engineBasics`,
`editingTools`) with copy as image after the first and the template icons and element templates
after the second, so a client that lists the segments in order gets the modeler's order without
those three. The template icons are their own feature on every built-in surface (`createModeler`
for each engine, `createDesigner`, `createViewer` and `DiffViewer`): Camunda 8 writes the icon into
the XML, so drawing it needs no loaded templates (#2980); a Camunda 7 model stores none (#2981). Every
`BpmnModeler` method delegates to the surface or an accessor; the settings fan-out stays in the
facade, because the kernel keeps no settings bag. `additionalModules`/`moddleExtensions` become one
`caller` feature at the end, and an in-repo caller's `plugins` go to the kernel's `plugins` list
([add-ons](bpmn-plugins.md#ownership)). Choices and their costs:

- **Host callbacks through accessors, not factory options.** An option that registers a value adds a
  module line, so the facade wires `onErrors` and the ID settings through the accessors after
  construction, and the module list stays as before. The cost is a facade step between construction
  and the first diagram.
- **The constructor stays public in the types.** Its 1.x signature still compiles for `new` and
  `extends`, so the switch needs no major release. It throws unless it receives the module-private
  surface handoff from `createModelerFrom`, which keeps the kernel's surface types out of
  `index.d.ts`. The cost is a runtime error where 1.x returned an instance that never initialised.
- **`createModelerFrom` awaits the features itself**, so a failed engine chunk rejects with its own
  error rather than the kernel's "feature #n failed to load". No handle exists yet, so no destroy
  guard is lost; this preset skips the kernel's wrapping.
- **One moddle prefix under two keys still fails.** The kernel would keep the later package, but
  moddle rejected the pair, and `moddlePrefixUnderTwoKeys` keeps that rejection for the caller's
  options, counting bpmn-js's own six packages, so one of their prefixes under a caller's key fails
  too. Add-ons come through `plugins` and follow the merge's rules; an npm caller who passes
  `/plugins`' modules as options keeps the throw and its fallback. A caller that lists another
  prefix under the engine's key keeps both packages, where bpmn-js kept only the caller's.
- **The caller feature is a built-in**, so providing `surfaceRoots` or `surfaceMode` fails the build
  instead of overriding silently, and a `diagramTemplate` it provides changes what `newDiagram`
  opens.
- **The kernel moves `data-bpmn-mode`** after construction, so a caller's listener on
  `surface.mode.changed` at the default priority now runs before the attribute moves; the panel
  filter, lint and the host callback keep their order.

### The designer preset

`createDesigner` builds `designerFeatures` on an editing surface without a `mode` and wraps it in
`BpmnDesigner`, which delegates as the modeler facade does. It keeps its list and the moddle
rejection above. Choices and their costs:

- **The panel is two features.** `neutralPanel()` is the forked renderer with the plain-BPMN
  provider; the shared `propertiesPanel()` adds where the panel renders, the mode filter and the
  custom groups, so an engine-free kernel client lists the same two. The cost is a registered
  `propertiesPanelRoot` that nothing on that surface injects; `neutralPanel()` requires it only so
  the list fails without `propertiesPanel()`.
- **The constructor is private.** No entry exports the class, so it needs no public constructor that
  throws. The surface reaches it through a module function, not a static method, which keeps the
  kernel's surface types out of `design.d.ts`; `check-dts` fails on one in any entry.
- **The caller's modules meet the built-in rules.** One that provides `surfaceRoots` or
  `surfaceMode` fails the build, where it took effect before; one that provides `diagramTemplate` or
  `popupMenuAnnotationOverrides` now changes `newDiagram` and the popup-menu texts.
- **Construction settles first.** The canvas is in the container once `createDesigner` resolves, not
  when the call returns.
- **The designer imports the panel's stylesheet itself**, because `neutralPanel()` deep-imports its
  modules so the viewer can list it, so a client's design chunk keeps a second copy beside
  `design.css`'s. Dropping it would save 54 KB of CSS in Orca, but it moves the cascade, so it waits
  for a look at the Design surface in each host, light and dark.

### The viewer preset

`createViewer` builds `viewerFeatures` on a `NavigatedViewer` surface and wraps it in `BpmnViewer`,
with the designer's private constructor and module function. Choices and their costs:

- **Three readonly features.** `outline()` brings the outlines `NavigatedViewer` leaves out,
  `readonlyTokenSimulation()` the simulator's build without `modeling`, and
  `readonlyModelNavigation()` diagram-js's context pad, because bpmn-js's needs modeling. The last
  two take their editing counterparts' ids, as variants of one feature; nothing stops a list from
  naming both. Each sits in its own file, so no editing bundle reaches the viewer-only modules.
- **The panel is the designer's two features**, with the same uninjected `propertiesPanelRoot`.
- **The kernel's rules reach the viewer.** The theme is set while the surface builds, a caller
  module that provides `surfaceRoots` or `surfaceMode` fails the build (one providing `surfaceMode`
  set the panel's mode filter before), a moddle prefix under two keys is rejected as moddle rejected
  it, a moddle key set to nothing is left out, and construction settles first, as on the designer.

### The template preview preset

`createTemplatePreview` builds each engine's modeler with `createModeler`, so a template previews on
the list it is applied with; only FEEL popups differ, opening in the panel parent because the
preview's canvas is hidden. A surface of its own would have to copy the facade's
`setElementTemplates` and its error reporting. The preview's logic sits in
`templatePreview/service/` behind the `CreatePreviewModeler` port, which names no preset, so the
role rules need no exception; the typecheck keeps the port in step with `BpmnModeler`. The cost:
every `createModeler` change reaches the preview.

### In-repo clients compose their own list

Orca's Implement surface is `createModelerFrom` over Orca's own list
(`apps/orca-plugin/src/adapter/out/implementFeatures.ts`): the three segments, without copy as image,
the template icons and the element templates. Orca offers none: it loads no templates and keeps
their icon renderer out with them, and copy as image writes
through `navigator.clipboard`, whose permission Orca's frame denies. Leaving them out takes about
18% off the assembled plugin. In the templates' place Orca lists `templateUnlinking`, which unlinks
a templated element when it is replaced, as the library does for a template it does not know, so
Orca keeps main's replace result; its pins hold the one added module.

No Orca surface lists a host capability (code links, inline scripting, model navigation, definition
search): the sandbox gives the plugin no workspace to reach. The presets take them as an argument
beside the feature lists, and Orca builds Design and View with `createDesignerFrom` and
`createViewerFrom` over the published lists without them and without the template icons; a spec
keeps those lists equal to the presets' without both, which took about 1% off the assembled plugin. Orca reaches these
through `@miragon/bpmn-modeler/unpublished`, a `tsconfig.base.json` path with no `package.json`
export and no lib-build entry: Orca builds the package from source, so nothing is published. A
`package.json` export would publish a subpath, a root `@internal` export would change `index.d.ts`,
a relative import into the package's `src/` fails the repo check on unresolved relative imports, and
`paths` in Orca's tsconfig would replace the base paths. `@miragon/bpmn-modeler/testing` lends the
pin harness to Orca's spec the same way. Both paths stay now that `/features/*` is published:
Orca's lists are temporary until it loads the shared webview (#2366), and publishing for it would
freeze an API around them (#2217).

The presets' `onEditLost` option is held back the same way (`SurfaceLossOptions` on
`@miragon/bpmn-modeler/unpublished`, type only): the BPMN page needs a lost edit's element and
text for its host's notice, and the conflict rules of
[#3005](https://github.com/Miragon/bpmn-modeler/issues/3005) may still change what a loss carries.
The presets reach the kernel through the internal `buildSurface`, which takes it, so the published
`createSurface` options stay as they are; npm embedders get the same lines through `onWarning`. The
editing lock's accessor, `editingLockOf`, and the import guard's question, `isReadableBy`, come
through a third path, `@miragon/bpmn-modeler/unpublished-editing`: the BPMN page imports it
statically, and from `unpublished.ts` that import would pull the presets into the page's first
chunk. `isReadableBy` asks the surface's own guard under the kernel DI name `diagramTextGuard`
rather than importing it: a dynamic import from the page would make the guard, with bpmn-js's
importer it shares with every surface, a chunk of its own, and Design, the diff and the merge view
would each fetch eleven files at once ([Bundle and CSP](webview-protocol-and-sync.md#bundle-and-csp)). The cost is an eighth
kernel name, reserved, so a feature cannot replace the guard the page asks.

The cost: two import paths npm users do not have, which a contributor could take for published ones.
In Orca, a templated element shows its engine's raw fields instead of "Template not found", and can
no longer be unlinked from the panel. `templateUnlinking` copies only the library's replace rule,
and a library change to it is not followed: on C8, deleting a templated element no longer removes
its templated message or signal, and a pasted one shares the original's. Ctrl+Shift+C falls through
to the element copy. Orca's page loads `themesWithoutElementTemplates.css`, unpublished, which
repeats the theme list (a spec keeps it equal to `themes.css` minus the two template sheets). The
published sheets keep their rules, but the template rules now come after rules that never style the
same elements. The two template-button rules of `dark-theme/properties-panel.css` still reach Orca,
because `viewer.css` and `design.css` import that sheet too. Lending the pin harness through
`src/testing/` rather than `src/__fixtures__/` puts about 730 lines of harness under the size,
complexity and coverage measures, which skip only fixture folders.

### Defaults and failure

Composition hands every surface focus/Escape and the two [canvas corners](canvas-corners.md), right
after the kernel's modules; the corners bring diagram-js's hover tooltip, which a viewer lacks
otherwise.
When a constructor throws after its modules initialised (in bpmn-js's `attach` event), the kernel
fires `diagram.destroy`, so no listener or the clipboard polyfill's `execCommand` patch survives. It
handles the errors that listeners of a half-built instance throw then, so every listener runs and
the console shows only the construction error.

## Consequences and enforcement

The [architecture spec](../../packages/bpmn-modeler/src/architecture.spec.ts) checks that `kernel/`
imports nothing outside itself but `@miragon/bpmn-modeler-types`, `@miragon/bpmn-modeler-browser`,
`@miragon/bpmn-modeler-diff` (whose pure `/domain` entry the canvas patch compares texts with,
rather than a second walk over the moddle tree) and npm, through `kernelImportViolations` in `@miragon/architecture-testing`, the rule the core's
spec runs on its own `kernel/` with only `@miragon/bpmn-modeler-types`, and that every DI name the
kernel spells out, in a lookup or an `$inject` list, is one the bpmn-js base, the diagram-js core
or the kernel provides, with no exception left. A name built at runtime instead of written as a
literal escapes it. The engine-neutral rule for `/design` and the rule that keeps the panel
library's root entry out of `/viewer` follow value imports from the entry, because the presets'
features sit behind relative imports. The package spec forbids host modules (`isHostModule`:
`vscode`, `electron`, every Node built-in but `path`), type-only imports included, in the package
source and in every library file it reaches through workspace and relative imports, since the
build inlines that code into the features. For this host-free package that overrides the hexagonal
rule's allowance of host modules in `adapter/` and `composition/`, where the factories live.

The [viewer-surface check](../../packages/bpmn-modeler/scripts/check-viewer-surface-bundle.mjs)
builds a viewer-only client of `src/kernel.ts` on `viewerBase` and allows no `Modeler`, no prebuilt
`bpmn-modeler` bundle, no [feature library](workspace-layouts.md#feature-library-layout) and no package file outside the kernel's own
closure. The packed-package smoke ([release and
publishing](release-and-publishing.md#packing-and-publishing)) renders three sample clients of the
published entries and checks that each bundles only the base and the features it lists. The
architecture spec lets a `src/features/<kebab>.ts` import only `kernel/` and its own factory's
folder, never another entry's factory or accessor; a re-export of another function of that folder
passes. The [feature reach check](../../packages/bpmn-modeler/scripts/check-feature-reach.mjs)
verifies the reach in the built bundle: it fails the lib build when a `/features/<kebab>` entry,
through any chunk it imports statically or lazily, holds a package module outside `kernel/` and the
folder of the factory the entry imports, or another entry's factory or accessor from that folder.
As in the source rule, the folder's other modules pass, even one only a sibling's factory imports,
and library code passes; an output chunking that groups features together fails it. The [feature
merge spec](../../packages/bpmn-modeler/src/kernel/domain/featureMerge.spec.ts) pins the merge order
and the failure rules. The [preset module
pins](../../packages/bpmn-modeler/src/composition/presetModulePins.browser.spec.ts) hold the order
the modeler's feature list flattens to, and the
[builds-alone](../../packages/bpmn-modeler/src/composition/presets/featuresBuildAlone.browser.spec.ts)
spec builds each factory on the kernel by itself. Both read their rows from the [feature
catalog](../../packages/bpmn-modeler/src/testing/featureCatalog.ts), whose spec fails a function
exported from a feature folder's `adapter/in/*Feature.ts` that has no row.

The stay-in-roots
[spec](../../packages/bpmn-modeler/src/composition/presets/featuresStayInRoots.browser.spec.ts)
builds each catalog row and the four presets under a document-wide mutation observer, takes the same
interactions on each and destroys it. A node added outside `surfaceRoots` fails unless a
`KNOWN_ESCAPES` entry keyed to an issue lists it for that feature (none is listed now); the
chooser's overlay and the append menu's click-away must lie within their container's rectangle.
It cannot see document listeners, attribute writes, a stylesheet added to `<head>` (allowed for
Vite's lazy CSS and CodeMirror), a node that stays inside a root but paints past it, or anything
that needs an interaction it does not take.

Orca's [Implement pins](../../apps/orca-plugin/src/adapter/out/implementFeatures.browser.spec.ts)
hold its flattened list for C7 and C8 and its delta to `createModeler`: exactly the two features
removed and `templateUnlinking` added. The [dropped-feature
check](../../apps/orca-plugin/scripts/check-dropped-features.mjs) fails Orca's Vite build on a
module of the two features' libraries, on one of the four host-capability libraries' barrels, or on
an emitted stylesheet that holds a selector only `element-templates.css` or the chooser declares.
The architecture spec keeps the import closure of `unpublished.ts`, dynamic imports included, away
from `copyAsImage/` and `elementTemplates/adapter/`.

# BPMN modeler kernel

- Status: accepted
- Last reviewed: 2026-12-01

## Context

`@miragon/bpmn-modeler` is moving to one minimal kernel. Every feature, built-in or plugin,
reaches it through one `BpmnFeature` contract (#2802). The kernel sits next to the presets
(`createModeler`, `createDesigner`, `createViewer`, `createTemplatePreview`), and all four build on
it. Surfaces, modes and the lifecycle contract
are in [BPMN modeler](bpmn-modeler.md). The folder rules are in
[Role folders](role-folders.md#modeler-package-layout).

## Decision

### One kernel

One kernel, not one per surface: `createSurface(container, { base, features, plugins?, mode?,
extraRoots?, … })` over the two-phase `KernelSurface`. `@miragon/bpmn-modeler/kernel` publishes it `@experimental`, under [Experimental exports](release-and-publishing.md#experimental-exports), with the surface, option and feature types, the DI names below and two base loaders; types the root entry publishes stay there, so one declaration is never experimental in one entry and semver in another. Plugin loading (`loadPluginFeatures`) is held back. #2217's three kernels and its per-surface kernel rule are retired; the round-trip
guarantee moves to the presets and the engine features. A kernel client that loads a tagged model on a modeler base without that engine's feature gets one `onWarning` per engine (`reportMissingEngineModdle`, on by default). A viewer base never warns: moddle keeps the engine's attributes and extension elements as generic ones, so nothing is lost. The presets turn it off: the designer carries no engine on purpose, and the modeler's engine is the one its host picked for the document. `base` is `Modeler` or `NavigatedViewer`,
as a value or a lazy import, so a viewer-only client bundles no `Modeler`. `/kernel` exports the
lazy imports as `modelerBase()` and `viewerBase()`, which load this package's own bpmn-js, so a
kernel client never installs bpmn-js or tracks our pin, and a nested install never holds two
copies of diagram-js. The cost is two more experimental names, and the `Modeler` stays out of a
viewer-only client only when its bundler drops unused exports. Making bpmn-js a peer dependency
was rejected: it would change the install of every root-entry client. A handle holds only its
kind's members, so `"newDiagram" in handle` agrees with the types. Editing surfaces with and
without a `mode` (and `setMode`) share `base: "modeler"`, so mode guards narrow on
`"setMode" in handle`, not on `base`.

### Kernel stylesheet

`kernel.css` is a seventh published sheet: bpmn-js's diagram and font sheets, the fit button
(`fitViewportButton.css`, split out of `canvasOverlays.css`, which now imports it and the minimap
offset) and the dark diagram overrides with the `--dt-*` palette that the feature sheets read but do
not define. It cuts only leaves `viewer.css` ships, in that order, so it is never loaded together
with a surface sheet. Its own Vite build sets `base: "./"`: the viewer build writes the font's
legacy `url()`s root-relative (`/bpmn.eot`), which a client's bundler cannot resolve. A palette
copy in each feature sheet was rejected, since it would reverse #2884 and still give no dark
canvas, and so was requiring a surface sheet, which carries other features' rules. The cost is
128 kB (53 kB gzipped, mostly the embedded font) that a client loads beside its feature sheets.

### Kernel DI names

**Four kernel DI names** are all a feature gets from the package: `surfaceMode` with
`surface.mode.changed` (only on a modeler base given a `mode`, so `createDesigner` keeps none),
`surfaceRoots` (the container, then `extraRoots`, known before construction so every `__init__`
sees it), and the `debounceInput` and optional `diagramTemplate` slots (`newDiagram` asks the
latter before `createDiagram`). Only the kernel provides the first two. `/kernel` exports the four
names and the event as constants with their value types; `SURFACE_MODE_CHANGED` and its event type
go beyond the four because `surfaceMode` offers only `get()`, so a feature could not follow a change
without them. The `debounceInput` slot takes a `FlushableDebounceInput`: the kernel calls its
`hasPending()` and `flush()`, so a plain debounce breaks `hasPendingInput` and the flush before a
save. It owns `data-bpmn-theme`
and, with a mode, `data-bpmn-mode` on the roots. Besides the names, a feature reaches another folder only through
`kernel/`; a surface may also name other folders' `port/` and `domain/` types
([role folders](role-folders.md#modeler-package-layout)). A helper that features and the kernel share, such as
`installForDiagramLifetime`, lives in `@miragon/bpmn-modeler-browser`, so publishing a feature
does not make kernel internals part of the export map.

The kernel names no feature's DI service either. It looks up only what a bpmn-js base, the
diagram-js core or its own four names provide. A host reaches a feature through a typed accessor
in the feature's `service/` (`layoutOf`, `elementIdsOf`, `appendMenuOf`, `elementTemplatesOf`,
`transactionBoundariesOf`, `alignToOriginOf`), which returns `undefined` when the surface lacks the
feature, so a host never holds the didi injector. An accessor over a library wraps helpers there,
which keep the lookup, the presence check and the logic usable without this package; an accessor
over a feature folder takes its DI names from that folder's `domain/`, which its module uses too.
Either way each DI name is written once in this package. The chooser library looks
`elementTemplateOffer` up by its own literal; `elementTemplateChooser.browser.spec.ts` ("lists no
hidden template") pins the two spellings together. The cost is one more file per feature, and each preset
keeps its own answer for a missing feature. Code links and inline scripting have accessors too
(`codeLinkOf`, `inlineScriptingOf`) over glue files in their libraries (`implementationStatus`,
`surfaceScripts`, `scriptModel`), which the accessors and the modeler preset deep-import instead of
the barrels, so a client without the features keeps their modules, context pads and styles out of
its bundle. The preset's script writes and script-task list still call the glue directly, because
a host sends them to any modeler surface, C8 included, where the feature is never built (the
"Generate Script Files for Script Tasks" command asks every engine for its script tasks). Lint's accessor is `lintOf(surface)`; the presets
wrap it, so a push to a surface built without the lint module warns and does nothing.

Two features meet on shared vocabulary in `kernel/domain/`, which is not a kernel DI name: the
engine feature provides the optional `popupMenuAnnotationOverrides` value and the popup-menu
annotations read it.

### The two-list merge

The merge is pure and lives in `kernel/domain/`. `features` merge in list order, then `plugins`,
so a plugin's provider wins and never the reverse. Config merges plain objects key by key, and any
other value replaces the earlier one. `undefined` leaves the earlier value, so no later feature or
plugin unsets a key. Moddle packages merge by prefix. Async features are awaited first. A built-in
fails the surface, named by id or position, when it rejects, is malformed, misses a `requires`
name, or claims a kernel name or config key. A plugin that does any of these is dropped and
reported through `onWarning`, and so is one whose package names no prefix or URI, claims a string
that bpmn-js's own packages (`kernel/domain/moddlePackages.ts`, checked against `bpmn-moddle`),
the built-in packages left after the merge or an earlier plugin hold, or lists one twice. moddle
keeps prefixes and URIs in one namespace and rejects a second package with any string in it, which
failed the surface; replacing a package breaks what its owner reads. Built-ins may replace each other's packages,
as the caller's options do. Requirements settle before packages, so a plugin dropped for a missing
name holds none; one that loses its requirement only through a moddle drop still blocks a later
plugin's package. `requires` reads only what features and the kernel provide, so base services
(`copyPaste`) are not listed. A plugin module that throws in construction still fails the surface.

### Feature factories

Each feature folder offers a factory in `adapter/in/` that returns a `BpmnFeature` with what the
presets register today, so putting a preset on the kernel changes no DI winner, config or moddle.
The engine features, the engine's template modules and the transaction boundaries load through a
dynamic import, so a page parses only the engine it opens; the cost is an async factory.
`requires` names only what proves the dependency: `elementTemplates` requires `propertiesPanel`
and `bpmnPropertiesProvider`, because the forked panel provides the first too, and on C7 the
template provider module depends on the engine's provider, so requiring that one would prove
nothing.

A feature renders only into the roots the client hands over (`surfaceRoots`: the canvas container
and the panel parent) and imports no host module or `@miragon/bpmn-modeler-shared`, type-only
imports included. The cost is two known exceptions: the append menu mounts on `document.body`
(#2873), and the template chooser's overlay covers the viewport (#2874).
`propertiesPanel()` defaults `feelPopupContainer` to its `parent`, and inline scripting requires
`propertiesPanelRoot` and finds the panel only through it. UI outside the editor area stays out of
scope.

### The modeler preset

`createModeler` is a preset in `composition/`: `createModelerFrom` (in `composition/presets/`)
over `modelerFeatures`. `createModelerFrom` awaits a feature list, calls `createSurface({ base:
Modeler, features, mode, extraRoots: [panel parent], … })` and wraps the surface in `BpmnModeler`
(`composition/presets/bpmnModeler.ts`). `modelerFeatures` is the three editing segments in
`editingSegments.ts` (`canvasBasics`, `engineBasics`, `editingTools`) with copy as image after the
first and the element templates after the second. A client that lists the segments in this order
gets the modeler's order without the two features. Every `BpmnModeler` method delegates to the
surface or an accessor; the settings fan-out stays in the facade, because the kernel keeps no
settings bag. Options become features, and `additionalModules`/`moddleExtensions` one `caller`
feature at the end. An in-repo caller's `plugins` go to the kernel's `plugins` list ([add-ons](bpmn-plugins.md#ownership)). Choices and their costs:

- **Host callbacks through accessors, not factory options.** The design gave the factories their
  host contract (`elementTemplates(engine, { onErrors })`, `elementIds({ settings })`). An option
  that registers a value adds a module line, so the facade wires `onErrors` and the ID settings
  through the accessors after construction instead, and the module list stays as before. The cost
  is a facade step between construction and the first diagram.
- **The constructor stays public in the types.** Its 1.x signature (container, options, an opaque
  third argument) still compiles for `new` and `extends`, so the switch needs no major release. It
  throws unless it receives the module-private surface handoff from `createModelerFrom`, which keeps
  the kernel's surface types out of `index.d.ts`. The cost is a runtime error where 1.x returned
  an instance that never initialised.
- **`createModelerFrom` awaits the features itself**, so a failed engine chunk rejects with its
  own error rather than the kernel's "feature #n failed to load". No handle exists yet, so no
  destroy guard is lost; the cost is that this preset skips the kernel's wrapping.
- **One moddle prefix under two keys still fails.** The kernel merges moddle by prefix and would
  keep the later package; moddle itself rejects the pair, and `moddlePrefixUnderTwoKeys` (beside
  `createModeler`) keeps that rejection for the caller's options. Add-ons come through the kernel's
  `plugins` list and follow the merge's moddle rules instead; an npm caller who still passes
  `/plugins`' modules as options keeps the throw and its fallback. The check counts bpmn-js's own
  six packages, so a
  caller's package with one of their prefixes under another key still fails. A caller that lists
  another prefix under the engine's key keeps both packages, where bpmn-js kept only the caller's.
- **The caller feature is a built-in**, so it meets the built-in rules: providing `surfaceRoots` or
  `surfaceMode` fails the build instead of overriding silently, and a `diagramTemplate` it provides
  changes what `newDiagram` opens.
- **The kernel moves `data-bpmn-mode`** after construction, so a caller's listener on
  `surface.mode.changed` at the default priority now runs before the attribute moves; the panel
  filter, lint and the host callback keep their order.

### The designer preset

`createDesigner` builds `designerFeatures` on an editing surface without a `mode` and wraps it in
`BpmnDesigner` (`composition/presets/bpmnDesigner.ts`), whose methods delegate to the surface or
an accessor, as the modeler facade's do. It keeps the list it had and the moddle rejection above.
Choices and their costs:

- **The panel is two features.** `neutralPanel()` is the forked renderer with the plain-BPMN
  provider. The shared `propertiesPanel()` adds where the panel renders, the mode filter and the
  custom groups, as on the modeler, so an engine-free kernel client lists the same two. The cost
  is that the designer now registers `propertiesPanelRoot`, which nothing on that surface reads.
- **The popup-menu annotations are the shared feature's.** Its factory looks for the engine's
  overrides and finds none on the designer, so the content is the same. The pin shows a factory
  where it showed a value.
- **The constructor is private.** No entry exports the class, so no 1.x code constructs it, and
  it needs no public constructor that throws, as `BpmnModeler` has. The surface reaches it
  through a module function, not a static method, which keeps the kernel's surface types out of
  `design.d.ts`; `check-dts` fails on one in any entry.
- **The caller's modules meet the built-in rules**, as on the modeler. One that provides
  `surfaceRoots` or `surfaceMode` fails the build, where it took effect before. One that provides
  `diagramTemplate` or `popupMenuAnnotationOverrides` changes what `newDiagram` opens and the
  popup-menu texts, where the designer ignored both.
- **Construction settles first.** The kernel awaits its feature list before it builds, so the
  canvas is in the container once `createDesigner` resolves, not when the call returns.
- **The designer imports the panel's stylesheet itself.** `neutralPanel()` deep-imports its two
  modules so the viewer can list it, and `designerFeatures` imports the sheet the library's root
  entry brought, so a client's design chunk keeps a second copy on top of `design.css`'s. Dropping
  it would save 54 KB of CSS in Orca, but it moves the cascade, so it waits for a look at the
  Design surface in each host, light and dark.

### The viewer preset

`createViewer` builds `viewerFeatures` on a `NavigatedViewer` surface and wraps it in `BpmnViewer`
(`composition/presets/bpmnViewer.ts`), whose members delegate to the surface. It keeps the list it
had, with the same private constructor and module function as the designer. Choices and their
costs:

- **Three readonly features.** `outline()` brings the selection and hover outlines
  `NavigatedViewer` leaves out. `readonlyTokenSimulation()` is the simulator's viewer build, which
  needs no `modeling`. `readonlyModelNavigation()` brings diagram-js's context pad, because
  bpmn-js's needs modeling. The last two take their editing counterparts' ids, as variants of the
  same feature; nothing stops a list from naming both. Each sits in a file of its own, so no editing
  bundle reaches the viewer-only modules.
- **The panel is the designer's two features.** The viewer now registers `propertiesPanelRoot`,
  which nothing on a readonly surface reads.
- **The kernel's rules reach the viewer.** The theme is set while the surface builds, a caller
  module that provides `surfaceRoots` or `surfaceMode` fails the build (one providing
  `surfaceMode` set the panel's mode filter before), a moddle prefix under two keys is rejected
  as moddle rejected it, and a moddle key set to nothing is left out.
- **Construction settles first**, as on the designer: the canvas is in the container once
  `createViewer` resolves, not when the call returns.

### The template preview preset

`createTemplatePreview` builds each engine's modeler with `createModeler`, so a template previews
on the list it is applied with, and its pins differ from `createModeler`'s in one config value:
FEEL popups open in the panel parent (`propertiesPanel.feelPopupContainer`), because the preview's
canvas is hidden. A surface
of its own would have to copy the facade's `setElementTemplates` and its template error reporting.
The preview's own logic (the offscreen canvas, the render queue, restoring the last template that
rendered) sits in `templatePreview/service/` behind the `CreatePreviewModeler` port, and the preset
in `composition/` supplies the modelers. The service names no preset, so the role rules need no
exception for it. The cost: every `createModeler` change reaches the preview. The port picks four
members from the kernel's `EditingSurface` and adds the facade's `setElementTemplates`; the
typecheck keeps it in step, because the preset passes a `BpmnModeler` where the port expects a
`PreviewModeler`.

### In-repo clients compose their own list

Orca's Implement surface is `createModelerFrom` over Orca's own list
(`apps/orca-plugin/src/adapter/out/implementFeatures.ts`): the three segments, without copy as
image and the element templates. Orca offers neither: it loads no templates, and copy as image
writes through `navigator.clipboard`, whose permission Orca's frame denies (see
`memoryClipboard.ts`). Leaving both out takes about 5.0 MB (18 %) off the assembled plugin.
In the templates' place Orca lists `templateUnlinking`, which unlinks a templated element when it
is replaced, as the templates library does for a template it does not know: Orca keeps main's
replace result without the library. So Orca's list is not removals only; its pins hold the one
added module.

No Orca surface lists a host capability (code links, inline scripting, model navigation, definition
search): the sandbox gives the plugin no workspace to reach. The presets take them as an argument
(`hostCapabilities`, `designerCapabilities`, `viewerCapabilities` beside the feature lists), and
Orca builds Design and View with `createDesignerFrom` and `createViewerFrom` over the published
lists without them; a spec keeps those lists equal to the presets' without capabilities. Orca's
dropped-feature check fails on any of the four libraries' barrels. This took about 228 kB (1 %)
off the assembled plugin, 53 kB of it JavaScript.

Orca reaches the segments and `createModelerFrom` through `@miragon/bpmn-modeler/unpublished`, a
`tsconfig.base.json` path with no `package.json` export and no lib-build entry: Orca builds the
package from source, so nothing is published. A `package.json` export would publish a subpath, a
root `@internal` export would change `index.d.ts`, a relative import into the package's `src/`
fails the repo check on unresolved relative imports, and `paths` in Orca's tsconfig would replace
the base paths. `@miragon/bpmn-modeler/testing` lends the pin harness to Orca's spec the same way.
#2217's published feature entries replace both paths.

The cost: two import paths npm users do not have, which a contributor could take for published
ones. In Orca, a templated element shows its engine's raw fields instead of "Template not found",
and can no longer be unlinked from the panel. `templateUnlinking` copies the library's replace
rule, so a library change to it is not followed until someone copies it again. It copies only that
rule: on C8, deleting a templated element no longer removes its templated message or signal, and a
pasted one shares the original's instead of getting its own copy. Ctrl+Shift+C falls
through to the element copy. Orca's page loads `themesWithoutElementTemplates.css`, `themes.css`
without `element-templates.css` and the chooser's dark-theme overrides. No package build entry or
export reaches it, so it is not published; it repeats the theme list, and a spec keeps it equal to
`themes.css` minus those two sheets. The published sheets keep the same rules, but the template
rules now come after rules that never style the same elements. The two template-button rules of
`dark-theme/properties-panel.css` still reach Orca, because `viewer.css` and `design.css` import
that sheet too and leaving them out would split it three ways. Lending the pin harness through `src/testing/`
rather than `src/__fixtures__/` puts about 730 lines of test harness under the size, complexity and
coverage measures, which skip only fixture folders.

### Defaults and failure

Composition hands every surface focus/Escape and the fit button, right after the kernel's modules.
These two and the clipboard text polyfill install on `diagram.init`, after every other listener,
and leave on `diagram.destroy`. The kernel also fires `diagram.destroy` when a constructor throws
after its modules initialised (in bpmn-js's `attach` event), so no listener or `execCommand` patch
survives. It handles the errors that listeners of a half-built instance throw then, so every
listener runs and the console shows only the construction error.

## Consequences and enforcement

Narrowing on member presence (`"setMode" in handle`) is weaker than a discriminant field, and the
guards rely on the handle holding only its kind's members.

The [architecture spec](../../packages/bpmn-modeler/src/architecture.spec.ts) checks that
`kernel/` imports nothing outside itself but `@miragon/bpmn-modeler-types`,
`@miragon/bpmn-modeler-browser` and npm, with no exception left. The engine-neutral
rule for `/design` and the rule that keeps the panel library's root entry out of `/viewer` follow
value imports from the entry, because the presets' features sit behind relative imports, where a
rule on the entry's own imports would read nothing. The same spec reads every DI
name the kernel spells out, in a lookup or an `$inject` list. It allows the names the bpmn-js base
module trees, the diagram-js core and the kernel provide, with no exception left. A name the kernel builds at runtime instead of writing as a
literal escapes the check.

The [viewer-surface check](../../packages/bpmn-modeler/scripts/check-viewer-surface-bundle.mjs)
builds a viewer-only client of `src/kernel.ts` on `viewerBase` and reads its module ids. It allows
no `Modeler`, no prebuilt `bpmn-modeler` bundle, no `diagram-js` feature library, and no package
file outside `kernel/`, the entry, `createSurface`, the kernel defaults and the base loaders. The
packed-package smoke ([release and publishing](release-and-publishing.md#packing-and-publishing))
repeats it on the published entry. The
[feature merge spec](../../packages/bpmn-modeler/src/kernel/domain/featureMerge.spec.ts) pins the
merge order and the failure rules. A type spec in `kernelSurface.spec.ts` pins the
`"setMode" in handle` narrowing. The
[preset module pins](../../packages/bpmn-modeler/src/composition/presetModulePins.browser.spec.ts)
hold the order the modeler's feature list flattens to, and the
[builds-alone](../../packages/bpmn-modeler/src/composition/presets/featuresBuildAlone.browser.spec.ts)
spec builds each factory on the kernel by itself. Both it and the stay-in-roots spec read their rows
from the [feature catalog](../../packages/bpmn-modeler/src/testing/featureCatalog.ts), whose spec
fails a function exported from a feature folder's `adapter/in/*Feature.ts` that has no row;
`engineFeature` is covered through the two engine rows.

The [stay-in-roots](../../packages/bpmn-modeler/src/composition/presets/featuresStayInRoots.browser.spec.ts)
spec builds each catalog row, the engines with the panel (and inline scripting) and the four
presets under a document-wide mutation observer, takes the same interactions on each and destroys
it. A node added outside `surfaceRoots` fails unless its `KNOWN_ESCAPES` entry, keyed to an issue,
lists it for that feature; the chooser's overlay is an `it.fails` case that turns red once it is
confined. It cannot see document listeners, attribute writes, a stylesheet added to `<head>`
(allowed for Vite's lazy CSS and CodeMirror), a node that stays inside a root but paints past it,
or anything that needs an interaction it does not take.

The package's import rule (package spec) forbids host modules (`isHostModule`: `vscode`,
`electron`, every Node built-in but `path`), type-only imports included. That overrides, for this
host-free package, the hexagonal rule's allowance of host modules in `adapter/` and `composition/`,
where the factories live.

Orca's [Implement pins](../../apps/orca-plugin/src/adapter/out/implementFeatures.browser.spec.ts)
hold its flattened list for C7 and C8 and its delta to `createModeler` (`implement-c7.delta.txt`,
`implement-c8.delta.txt`), whose removals must be exactly the two features' modules, DI names,
`__init__` entries and config; the additions are `templateUnlinking`'s. The
[dropped-feature check](../../apps/orca-plugin/scripts/check-dropped-features.mjs) runs in Orca's
Vite build and fails on a module of the two features' libraries, or on an emitted stylesheet that
holds a selector only `element-templates.css` or the element-template chooser declares. The
architecture spec keeps the import closure of `unpublished.ts`, dynamic imports included, away from
`copyAsImage/` and `elementTemplates/adapter/`.

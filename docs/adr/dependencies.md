# Dependencies

- Status: accepted
- Last reviewed: 2026-12-27

## Context

The modeler builds on upstream bpmn-io packages whose identity matters (a second
copy of bpmn-js, diagram-js or preact breaks plugins and the properties panel),
reaches into undocumented upstream members, and straddles two TypeScript
compilers. This topic records how those dependencies are kept coherent and how
their advisories are handled. Release
mechanics are in [Release and publishing](release-and-publishing.md); the
standalone app's own dependency constraints are in [Standalone app](standalone-app.md).

## Contents

- [Private upstream APIs](#private-upstream-apis)
- [Identity-sensitive packages](#identity-sensitive-packages)
- [TypeScript compilers](#typescript-compilers)
- [Vulnerability handling](#vulnerability-handling)

## Decision

### Private upstream APIs

Confine access to undocumented upstream members behind small typed adapters, each
in an `upstreamInternals/` folder of its library (the package's lint adapter in
`src/bpmnlint/upstreamInternals/`). An adapter validates the runtime shape and
reports a descriptive error naming the dependency and the pinned expectation.
Callers use narrow public concepts, never private member names.

| Adapter | Assumption and enforcement |
| --- | --- |
| Clipboard `directEditingInternals` | `_textbox.content`; installed shape tested in Chromium |
| Kernel `directEditingInternals` | `_active.element`, `_active.context.text`, `_textbox.content`; installed shape tested in Chromium. The kernel keeps its own copy because it imports no feature library; on a shape change the import reports the error and commits the editor as before |
| Kernel `commandStackInternals` | `_currentExecution` (`actions`, `dirty`, `trigger`) and each action's `command`; installed shape tested in Chromium. On a shape change the kernel reports that error beside the command's, and the stack stays stuck as before |
| Modeler-browser `searchPadInternals` | `_searchInput`, `_results` and each result's `node`, `_cachedRootElement`, `_cachedSelection`, `_cachedViewbox`, `_search`, `_clearResults`, `_getCurrentResult`, `_scrollToNode` and `_preselect`; the installed SearchPad tested in jsdom. Shared by the BPMN kernel and the DMN DRD. On a shape change an import with the pad open reports the error and leaves the pad as before |
| Kernel `importInternals` | No private member: `importXML` parses through the `moddle` service before its first await, and `importBpmnDiagram` reads only `bpmnImporter`, `eventBus` and `canvas`, and ends by finding its root by id; the upstream-shape test, and the guard spec's comparison with bpmn-js for the root. On a shape change the import guard parses twice or accepts a text unchecked, and the kernel reports it once |
| Kernel `canvasPatchInternals` | The rules of bpmn-js's import a patch repeats ([as the import draws it](peer-change-patch.md#patching-the-canvas)), and the deep import of `ImportDockingFix`, which registers its fix in one listener on a stand-in bus and reads only the connection's `waypoints`, `source` and `target`; the upstream-shape test in Chromium. On a shape change a patched canvas can differ from an imported one until the next import; the export check still guards the text |
| Kernel `structuralPatchInternals` | `BpmnImporter.add` and `addLabel` called for one element outside an import, `DrilldownOverlayBehavior`'s `_canDrillDown`, `_addOverlay` and `_removeOverlay`, `moddle.ids`' `claim` and `unclaim`, and the `isMarkerVisible` a drawn exclusive gateway's DI gets; installed behaviour tested in Chromium. On a shape change a patch that adds, removes or replaces an element throws or fails its link or export check, and the text imports; a drilldown button alone could go missing until the next import ([added, removed and replaced elements](peer-change-patch.md#added-removed-and-replaced-elements)) |
| Kernel `bpmnUpdaterInternals` | `BpmnUpdater.updateSemanticParent`, which every semantic reparent runs through, and `updateBounds`, which writes each changed label's bounds, both overridden by the kernel's `bpmnUpdater`, the `labelTarget` a command that creates or deletes a label names in its context alone, and the private `UpdateFlowNodeRefsHandler.prototype._computeUpdates`, whose result the handler takes from a preset `context.updates`; installed shape tested in Chromium. On a shape change an edit writes what stock bpmn-js writes ([what an edit writes](crossing-edits.md#what-an-edit-writes)) |
| Kernel `listMembershipInternals` | The context members by which a bpmn-js command names what it takes out of a list (`shape`, `connection`, `dataStoreBo`, `updates`, `categoryValue`, …), read before each command, and each member's `$parent`; the lists read per command, and the container a data object's revert picks, tested in Chromium. On a shape change an undo appends to that list, as stock bpmn-js does ([what an edit writes](crossing-edits.md#what-an-edit-writes)) |
| Kernel `undoneReferenceInternals` | `connection.reconnect`'s `newSource`, whose default flow its revert deletes, `DataInputAssociationBehavior`'s placeholder `bpmn:Property`, `shape.delete`'s `newRootElement`, `BpmnUpdater.updateParent`, which skips a data store in a collaboration, and `label.create`'s `labelTarget`, whose category value `GroupBehavior`'s revert clears; installed behaviour tested in Chromium. On a shape change an undo or redo loses that reference as in stock bpmn-js |
| Kernel `diOrderingInternals` | The service name `bpmnDiOrdering`, which rewrites every plane into canvas order on `saveXML.start` and which the kernel registers its own order under, and `shape.replace`'s `oldShape` and `newShape` on `postExecuted`, which `TemplateUnlinkOnReplace` and `FollowNameBehavior` read too, unpinned; installed shape tested in Chromium. On a shape change an export writes stock bpmn-js's DI order, or a type change's DI goes after its canvas predecessor ([what an edit writes](crossing-edits.md#what-an-edit-writes)) |
| Diff `differResult` | Private differ category keys; real differ-result test |
| Diff `moddleNamespaces` | moddle-xml's `nsMap` option, its private `DEFAULT_NS_MAP` prefixes and the serializer declaring every `nsMap` prefix it writes (the [merge build](merge-build.md) relies on it); real parser and serializer test |
| Append-menu `popupMenuInternals` | `_getContext`; installed shape tested in Chromium |
| Properties-panel `panelRendererInternals` | `_layoutConfig`, `_container`, `_render` and `_destroy`, shared by the fork's renderer and bpmn-js-properties-panel's; installed upstream shape tested in Chromium, including that the panel follows the selection after a remount. The editing lock remounts the panel through it by unmounting `_container`'s tree, since the upstream `_destroy` also removes the renderer's own listeners; on a shape change the surface fails to build |
| Properties-panel `engineGroupData` | Copied engine group/entry IDs; real providers in Chromium and a template-prefix test in the library |
| Lint `lintingInternals` | The vendor's private formatting and overlay helpers; the upstream-shape test |
| Core `BpmnJsFlowRouteLayout` | The deep imports of bpmn-js's `ImportDockingFix`, `BpmnLayouter` and render helpers, and diagram-js's moved-anchor helpers, `getNewAttachPoint`, `CroppingConnectionDocking` and `DefaultRenderer`; `BpmnLayouter` reading only a registry stand-in, `ImportDockingFix` registering its fix on a `bpmnElement.added` listener of a stand-in bus, and `getConnectionPath` on `DefaultRenderer.prototype`. Enforced by `derivedRouteOracle.browser.spec.ts` against a real bpmn-js; the `bpmn-webview` and `modeler-core` targets list `yarn.lock`. On a shape change the oracle fails, and a merge that needs the route lays none and is refused ([routes](crossing-edit-geometry.md)) |
| Properties-panel blur of an unedited field | No private member: `[data-entry-id]` inside `.bio-properties-panel` and the commit in a `focusout` listener on the control. `visitedPanelField.browser.spec.ts` in both modeler packages and `formEditorInput.spec.ts` leave real fields. A shape change commits the shown text again, as upstream does |
| Properties-panel panel input put-back | No private member: the panel's public DOM (`[data-entry-id]`, `bio-properties-panel-<entry>` ids, `.bio-properties-panel-open-feel-popup`, a pop-up editor named after its entry) and CodeMirror's public `EditorView.findFromDOM`; the upstream-shape test. `@codemirror/view` is pinned exactly in the library and the package and moves with the bpmn-io Dependabot group. A shape change drops the input, as before the put-back |

Token simulation reuses three DI names of bpmn-js's modeling behaviours
(`boundaryEventBehavior`, `eventBasedGatewayBehavior`, `messageFlowBehavior`), so
bpmn-js's interceptors for them never run, and no release fixes it
(bpmn-io/bpmn-js-token-simulation#139). The package's
`tokenSimulation/adapter/in/tokenSimulationBehaviorNamesModule.ts` is the presets' only
entry for token simulation: it depends on it, so it loads after it, gives bpmn-js its names back
and builds the simulator's behaviours under `simulator*` names upstream does not use. It reads no private member, so it sits outside
`upstreamInternals/`, but it assumes token simulation's behaviour index modules and a
simulator that finds a behaviour by element type, not DI name. The
[behaviour and simulation specs](../../packages/bpmn-modeler/src/composition/tokenSimulationModelingBehaviors.browser.spec.ts)
fail where a bump breaks either side, and the preset pins show the providers; drop the
module once upstream stops reusing the names.

camunda-bpmn-js-behaviors 1.18.0 deletes the `camunda:errorEventDefinition`s of a Camunda 7
external task on every edit of the task's own properties that does not set its type to external, a
rename included. The package's `engines/adapter/in/externalTaskErrorDefinitions.ts` takes the
behaviour's DI name and deletes them only when an edit ends the external type. It is an override
and not a Yarn patch, because npm consumers install the behaviours themselves and a patch would not
reach them. Cost: definitions a file holds on a task that is not external stay, which the engine
ignores. The [spec](../../packages/bpmn-modeler/src/externalTaskErrorDefinitions.browser.spec.ts)
also runs the upstream behaviour and fails once a bump fixes it; drop the module then.

- The [package architecture tests](../../packages/bpmn-modeler/src/architecture.spec.ts)
  scan the package and inlined libraries and reject a private-member reach outside
  an `upstreamInternals/` folder (the vendored panel fork excepted, apart from its
  `modeFilter/` and `editingLock/` code). They read the
  folder, not file names.
- Installed-package tests make a dependency bump fail where its shape changed:
  [upstream shapes](../../packages/bpmn-modeler/src/upstreamShape.browser.spec.ts),
  [engine groups](../../packages/bpmn-modeler/src/engineGroupData.upstream.browser.spec.ts),
  [differ results](../../libs/bpmn-diff/src/compare/service/upstreamInternals/differResult.spec.ts),
  [moddle namespaces](../../libs/bpmn-diff/src/parse/domain/upstreamInternals/moddleNamespaces.spec.ts)
  and [template prefixes](../../libs/properties-panel/src/modeFilter/engineGroupData.upstream.spec.ts).
  The `bpmn-diff` and `properties-panel` targets list `yarn.lock` among their
  trigger paths so a lockfile-only bump re-runs the pins. The clipboard catches a
  shape failure, logs it and disables that path; the CI test is the standing
  failure signal.
- Type core DI lookups with the public core-service map and the internal
  `CoreServiceAccessor`; use minimal structural interfaces for non-core seams.
  Global didi service-map augmentation would expose too much and still not type
  private members. An architecture scan avoids a custom lint plugin or
  dependency-analysis tool for this rule.
- `no-explicit-any` is an error everywhere but in the vendored panel outside its mode
  filter and in the files [`.oxlintrc.json`](../../.oxlintrc.json) names. Keep the distinction between maintained adapter code and
  the upstream fork when updating dependencies.

### Identity-sensitive packages

bpmn-js, diagram-js, bpmn-moddle, moddle, the properties panels, element
templates and create-append-anything must each resolve to exactly one version: a
stale transitive range once nested a second bpmn-js under camunda-bpmn-js, so
Implement ran a different bpmn-js than View/Design.

- The [Yarn constraint](../../yarn.config.cjs) fails when such a package resolves
  to more than one version, and checks aligned dependency pins between published
  packages and in-repo consumers (peer dependencies excluded; conflicting shared
  pins fail instead of choosing one silently). CI also runs `yarn dedupe --check`.
  Dedupe only moves ranges up to the highest locked version, so the constraint
  still catches what dedupe cannot fix: an exact workspace pin older than a version
  a new transitive range resolved to (bump the pin), and ranges that do not
  overlap (add a root resolution). Immutable CI installs catch lockfile drift.
- As a second line of defence, every bundle that ships the BPMN or DMN modeler (both
  modeler webviews, the Orca editors and the BPMN package) spreads
  `modelerBundlePreset` from the root [`vite.shared.ts`](../../vite.shared.ts): one
  dedupe list of the set, the panel's `jsx-dev-runtime` alias and the preact JSX
  transform. The transform uses Vite 8's `oxc` option, because Vite types the
  `esbuild` option from esbuild, an optional peer the focused CI installs lack. The
  file is in the trigger paths of those bundles' CI targets.
- Dependabot never dedupes, so the
  [dedupe workflow](../../.github/workflows/dependabot-dedupe.yml) commits
  `yarn dedupe` onto its npm PRs with the release GitHub App (whose private key is
  therefore also a Dependabot secret); it skips the link step so no lifecycle
  script of a bumped package runs next to the write token. [Dependabot](../../.github/dependabot.yml)
  groups the bpmn-io stack across all update types so exact pins move with their
  dependents; a major there holds back the stack's minors until it lands or is
  closed. Theia and Electron have a group of their own: a Theia minor can ask for the
  next Electron major, which Dependabot holds back, so such a pull request fails until
  someone moves both by hand, and it blocks no other update.
- Published packages keep **exact pins** even where an upstream regular dependency
  declares the same package with a caret range (bpmn-js for `diagram-js` and
  `bpmn-moddle`, `@bpmn-io/diagram-js-ui` for `preact`, dmn-js for `diagram-js`).
  Yarn Berry resolves each descriptor to its highest match, so a consumer's fresh
  Yarn install nests a second copy whenever upstream has released past our pin; npm
  and pnpm reuse the pinned version. The package READMEs give Yarn consumers root
  `resolutions` at our pins, and grouped Dependabot updates bound the lag. Caret
  ranges would break the exact-pin rule, an exact peer dependency would not help
  (the upstream caret descriptor still resolves on its own), and bundling would
  break plugin interoperability. Moving the monorepo to another package manager
  does not change a consumer's resolver (pnpm is evaluated on other grounds in
  #1780).
- The core pins `bpmn-js` and `diagram-js` exactly for its route layout, so the constraint holds
  it to the webviews' versions and a bpmn-io group bump moves it with them.
- `@miragon/bpmn-modeler` declares `tiny-svg` and `@lezer/lr` directly to cover
  upstream undeclared imports; remove them only when upstream declares or stops
  using them. Hoisted installs hide such gaps, and strict Yarn PnP compatibility is
  not established by a hoisted build.

### TypeScript compilers

Use TypeScript 7 for the `tsc` CLI through the exact alias
`@typescript/native: npm:typescript@<version>`, and keep the JavaScript compiler
API available through `typescript: npm:@typescript/typescript6@<version>` for
`ts-loader`, declaration generation, the architecture engine and package
verification scripts. [Lint](linting.md) needs neither. TypeScript 7 cannot replace that API yet; use Microsoft's
[side-by-side setup](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/#running-side-by-side-with-typescript-6.0)
instead of rewriting those tools.

- Declare both aliases in every workspace that uses TypeScript so focused installs
  keep the CLI and the API independent of the root workspace.
- Keep the isolated packed-consumer check on TypeScript 6 to verify compatibility
  with existing consumers.
- Point API Extractor at the directory `ts.getDefaultLibFilePath` reports, since
  the compatibility wrapper holds no standard-library declarations.
- The root `build`, the architecture tests and the BPMN package's
  [packed-consumer smoke check](../../packages/bpmn-modeler/scripts/smoke-packed-consumer.mjs)
  exercise both compiler paths. Remove the compatibility alias only when all API
  consumers support the native compiler. Until then two TypeScript implementations
  stay and both CLI compilation and API-based tooling need checking on upgrade.

### Vulnerability handling

Nearly every advisory hits a transitive package, and most of those enter through
Theia and build tooling, not through the extensions or the published packages.
Dependabot version updates move direct dependencies only, so a transitive version
stays where the lockfile first resolved it until something re-resolves it.

- Dependabot security updates are on and
  [grouped per ecosystem](../../.github/dependabot.yml), so the open advisories
  arrive as one PR that re-resolves the affected packages within their declared
  ranges. Ungrouped they open one PR per package, up to ten at a time, each
  needing the dedupe commit.
- An advisory whose fix lies outside the range its parent declares is closed by
  bumping the parent, or by a root resolution when it reaches a shipped runtime
  (see [Dependency security overrides](standalone-app.md#dependency-security-overrides)).
  It is dismissed only with a stated reason, and only where the package runs in
  build or test tooling on our own input. An alert without a fix path stays open:
  a dismissed alert gets no security update once a fix ships.
- The CI audit gate (high for direct dependencies, critical for transitive ones)
  stays below the alert threshold on purpose: a new transitive advisory in Theia
  must not block every unrelated PR. The alerts and the grouped update carry the
  rest. The cost is that a high transitive advisory can sit on main until its
  security update is merged.
- The dependency graph holds no Gradle package of the IntelliJ plugin by itself,
  so a [workflow](../../.github/workflows/dependency-submission.yml) submits the
  resolved graph on main; without it those dependencies raise no alert. It
  submits the runtime classpath only, which is what the plugin ships. The full
  graph added the Gradle plugins' own classpath and the IDE's test framework,
  whose advisories (Jackson, jsoup) only a JetBrains release can move; the weekly
  Gradle version update is their fix. Advisories in build-time Gradle tooling are
  therefore not visible as alerts.
- CodeQL scans TypeScript, the workflows and the plugin's Kotlin. Kotlin needs a
  traced compilation, which adds a Gradle build to every run. Secret scanning
  with push protection is a repository setting, not a file in this repo.

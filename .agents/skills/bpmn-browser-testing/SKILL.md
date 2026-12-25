---
name: bpmn-browser-testing
description: Tests and inspects the BPMN modeler in a real browser through the webview previews and the Vitest browser specs. Use when verifying modeler interactions, modes, themes, diff, clipboard or linting.
---

# BPMN Browser Testing

Use the [architecture overview](../../../docs/vscode/contributing/architecture-overview.md)
for package and host boundaries. Browser behavior lives in `packages/bpmn-modeler`
and reusable libraries; `apps/bpmn-webview` adapts it to IDE messages.

## Choose the preview

Use **portless by default** for browser testing. Run commands from the repository
root with dependencies installed. Portless assigns an available application port
and gives each linked worktree a separate hostname. Open the URL printed by
portless, including its scheme, rather than Vite's internal localhost port.

| Target                     | Command                                                                  | What it exercises                                                                                                                                                                          |
| -------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| BPMN webview preview       | `corepack yarn dev:bpmn-webview`                                         | Webview bootstrap, mode strip, panel chrome, and protocol adapters against `PreviewHost`                                                                                                   |
| DMN webview preview        | `corepack yarn dev:dmn-webview`                                          | DMN bootstrap and dmn-js views against a sample decision                                                                                                                                   |
| Form / deployment previews | `corepack yarn dev:form-webview`, `corepack yarn dev:deployment-webview` | Form editor/preview and the deployment sidebar against their mock hosts                                                                                                                    |
| Add-ons view preview       | `corepack yarn dev:add-ons-webview`                                      | The add-ons list and detail, tabs, search and filter chips, the drill-down, reveal and results against a catalog with a row in every state                                                 |
| BPMN package browser specs | `corepack yarn workspace @miragon/bpmn-modeler test:browser`             | Public package surfaces in headless Chromium, without a host                                                                                                                               |
| BPMN webview browser specs | `corepack yarn workspace @miragon/bpmn-modeler-webview test:browser`     | The real webview bootstrap against an emulated VS Code extension host: document sync, a peer's writes, saves with the flush (designIQ's save policy optional), latency, real pointer drags |

Each `dev` script runs Vite with live updates through the workspace's own
`portless.json`. Every preview runs a development build whose `getHostApi()`
returns a mock host (`PreviewHost` in the BPMN webview); production bundles
never contain it.

For parallel sessions, check
`corepack yarn workspace @miragon/bpmn-modeler-webview exec portless list` and
reuse a running app in the same worktree. Separate instances within one worktree
need distinct portless `--name` values. Keep handles for processes you start,
stop only those processes, and leave the shared proxy running. Avoid `--force`,
which takes over another process's route. If portless needs setup, inspect
`portless service status` through the same workspace `exec` and report the
missing prerequisite.

The BPMN preview opens at `/`. Its development host in
`apps/bpmn-webview/src/adapter/out/browserPreview/`, one module per feature's
answers, serves a C7 fixture with the C7 and C8 sample element templates.
`?mode=` picks another document or one pane of a diff or merge view;
`PREVIEW_MODES` in `browserPreview/previewMode.ts` lists the modes and what
each serves (an untagged model in Design, diff panes with real
`bpmn-js-differ` highlights, merge panes with recorded merge states). A pane
has no partner for synchronized navigation. `?plugins` loads the sample
plugins (`?plugins=broken` adds one that throws), `&mergeXml=accept|refuse`
starts a merge pane with Merge XML offered, and `?modeSwitch=none` plays a
host without a mode switch, as IntelliJ is: no mode chip, and the model opens
at its engine's default mode; the panel host still carries `data-surface-mode`
and `aria-busy`. Workspace definition search answers from
`__fixtures__/mock-workspace-definitions.ts`. The DMN preview's hosts in
`apps/dmn-webview/src/adapter/out/browserPreview/` serve one sample decision,
and `?mode=diff-before|diff-after` one pane of the shipping change with its
real diff. The Add-ons view
preview serves `apps/add-ons-webview/src/adapter/out/browserPreview/mockCatalog.ts`;
its query flags pick the catalog state, a revealed add-on, the Review preset, a
stale first allow, the brand theme, the page and a detail page's add-on, and
`previewFlagsOf` in `browserPreview/previewFlags.ts` lists each flag with its
values. Resize the window across 640px to see both layouts:
two panes from 640px, the drill-down with Back below (container queries, so
no reload). Drive it by clicking and with Tab, arrow keys in the tabs and the
"…" menus, and read the accessibility snapshot; after load the page has
exactly one `role=status` node.

### Not available in a browser preview

- A C8 model: PreviewHost serves only the C7 and untagged fixtures, so C8
  Implement properties need a host or a browser spec.
- Lint findings: PreviewHost answers the lint-config request with no config, so no
  bpmnlint overlays or results appear.
- Two-pane diff, synchronized diff navigation, and several modelers on one page:
  each preview hosts a single instance.
- The public viewer and designer factories outside the webview bootstrap.

Cover these with the package browser specs in `packages/bpmn-modeler/src/**/*.browser.spec.ts`
(lifecycle, designer contract, viewer round trip, `DiffViewer`, clipboard
bridge, bpmnlint) or with a host integration check. The specs need Playwright's
Chromium installed.

Use a plain `serve` script only when portless is unavailable or direct Vite was
explicitly requested; use its printed URL and avoid hard-coded ports. `watch`
rebuilds files for an IDE and does not start a browser preview server.

## Browser tools and readiness

Discover the current client's browser tools and inspect their schemas. Prefer
Playwright MCP; setup is documented in
[Development: Coding agents](../../../docs/vscode/contributing/development.md#coding-agents).
Tool prefixes vary between clients. Run snippets using `page` in the exposed
Playwright-code tool (`browser_run_code` or its version-specific equivalent).
`browser_evaluate` executes inside the page and has no Playwright `page` object.

If MCP tools are unavailable, state the limitation and use existing local browser
automation when available. Report source-only checks separately from browser
verification. If neither browser option is available, continue source inspection
and report browser verification as unverified.

Wait for visible diagram shapes and the panel to finish loading. On the main
editor pages, `#js-properties-panel[aria-busy="false"]` signals a settled mode.
Check the active mode before editing: **View** is read-only, **Design** exposes
engine-neutral properties, and **Implement** exposes engine-specific settings.
An untagged model cannot enter Implement. After switching modes, reacquire
locators because the surface may have been recreated.

## Interact with the editor

Use snapshots for HTML controls and screenshots for diagram geometry. Palette
and context-pad titles are useful locators, but inspect the current DOM: icon
controls and SVG shapes may be absent from accessibility snapshots. Labels and
properties depend on engine, mode, templates, and locale.

| Main editor selector                                | Area                                                                           |
| --------------------------------------------------- | ------------------------------------------------------------------------------ |
| `#js-canvas`                                        | SVG diagram and palette                                                        |
| `.modeler-canvas-corner[data-corner="bottom-left"]` | Simulate and the lint chip                                                     |
| `.view-island` (in `[data-corner="bottom-right"]`)  | Minimap toggle, `.zoom-out`, `.zoom-level`, `.zoom-in`, `.fit-viewport-button` |
| `.panel-header .mode-tab[data-mode]`                | View / Design / Implement tabs; `aria-selected` marks the current mode         |
| `#js-properties-panel`                              | Panel host; carries `data-surface-mode` / `aria-busy`                          |
| `#js-properties-panel-mount`                        | Current surface's properties                                                   |
| `.panel-header-close` / `#js-panel-edge-toggle`     | Close the panel from its header / reopen it while collapsed                    |
| `#js-panel-resizer`                                 | Resize and collapse controls                                                   |

In a diff pane the palette, panel, and resizer are hidden. Avoid global
`.first()` selectors that hide ambiguity.

Prefer click-then-click creation over HTML drag-and-drop: bpmn-js uses its own
SVG dragging lifecycle. Choose an empty placement point from a screenshot,
relative to the current canvas bounds rather than fixed viewport coordinates.
For example, when the lower middle of the canvas is empty:

```js
const canvas = page.locator("#js-canvas");
await canvas.locator(".djs-palette").getByTitle("Create task", { exact: true }).click();
const box = await canvas.boundingBox();
if (!box) throw new Error("Canvas is not visible");
await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.8);
```

Select an existing shape with a scoped DOM locator when its BPMN ID is known:
`#js-canvas .djs-shape[data-element-id="ServiceTask_1"]`. Discover IDs from the
fixture or rendered DOM; otherwise use screenshot coordinates. Coordinates and
IDs from one example are not portable to another.

To change type, select the shape, click **Change element**, inspect the popup,
and choose the requested type. To connect elements, select the source, click
**Connect to other element**, then click the target. Confirm the resulting shape
or connection visually and inspect its properties. Do not assume C8's **Task
definition / Job type** fields exist in the default C7 preview.

## Verify behavior and diagnose failures

- Exercise the requested behavior through UI controls, checking the result after
  each meaningful action. For property edits, verify the displayed value and any
  affected label; the panel's input debounce (600 ms) runs before its outbound sync.
- Check `data-bpmn-theme` on the actual canvas/panel. The BPMN shell's
  `?theme=dark` adds a body class, but PreviewHost sends `colorTheme: "light"`,
  which overrides it. To test dark mode, post a settings message after load and
  verify the effective theme:
  `window.postMessage({ type: "BpmnModelerSettingQuery", setting: { alignToOrigin: false, showTransactionBoundaries: true, colorTheme: "dark" } }, "*")`.
  The DMN preview's MockHost sends `automatic`, so `?theme=dark` applies there.
- Record console errors and failed requests. A blank preview with an unresolved
  `@bpmn-io/properties-panel/preact/jsx-dev-runtime` import means the
  `jsx-dev-runtime` → `jsx-runtime` alias is missing: the app's Vite config does
  not spread `modelerBundlePreset` from the root `vite.shared.ts`, or sets its own
  `resolve` without spreading `modelerBundlePreset.resolve`.
  Missing theme-link errors are not an expected baseline for current theming.
  Rejected-template warnings for the C8 samples on the C7 fixture are expected.
- Browser previews use native clipboard behavior. PreviewHost logs document sync
  and several capability commands; it does not save files or perform IDE
  navigation. It routes each command from the table in
  `browserPreview/previewCommands.ts`: a new webview command needs a row there,
  an answer or `{ ignored: reason }`, or the webview fails to compile. The
  webview's side of document sync, outside edits and the save flush has the
  webview browser specs; see below. The host's side keeps the core's specs
  (`PendingEditsFlush`, `orderedDocumentDispatch`, `createTestHost`) and the
  VS Code smoke test, and the real host clipboard and editor lifecycle need
  host integration checks; consult [custom editors](../vscode-custom-editors/SKILL.md),
  [webviews](../vscode-webviews/SKILL.md), or
  [IntelliJ](../intellij-plugin/SKILL.md).

### Webview browser specs against an emulated host

`apps/bpmn-webview/src/composition/*.browser.spec.ts` boot the real `bootstrap`
in Chromium through `WebviewUnderTest` (`src/testing/`) against
`EmulatedExtensionHost`, which keeps the host document, revisions and echo
drops as the core does, delays messages per direction, records every sync with
its outcome and every command the webview sent, and emulates the save flush
(`hostSaveFlush.ts`; designIQ's save policy with `designIqSaves`). It restates
the core's rules and applies a write at once, with no editor queue, so a
host-side change passes these specs and a peer's change during the host's own
write cannot be played. `hostDocumentSync` and `hostSaveFlush` pin that the
harness works. `peerChange*.browser.spec.ts` hold the outside changes: a
live-sync peer's write landing during a local move, a gesture, an open label
editor, panel or script input, the search pad, a paste, and a broken
intermediate text. Build them from the kit in `src/testing/`: `peerChange.ts`
(a peer's write and its import), `syncTiming.ts` (waits derived from the
product's import throttle and panel debounce, settling), `peerEdits.ts` (text edits and readers on the
host text) and `editorGestures.ts` (page-coordinate pointer steps, label and
panel typing).

`peerChangeCrossingSim.browser.spec.ts` is the crossing simulation: simulated
live-sync peers write while a person edits, in real time. Every person draws
edits from `TIMED_MIX` (`planRun` in `src/testing/crossingSchedule.ts`): the
local one through bpmn-js, the peers as text (`crossingOps.ts`). Each run is
judged by `judgePlacement` and fails on `criteriaViolations`, as the stepped
spec below; a loss counts as visible only where a notice the emulated host
showed (`host.notices`) names it. It logs one `PEER_SIM_RESULT {json}` line:
the counts, each loss with its relation, visibility and cause, the undo
figures (`importsPerMinute`, `undoClearsPerMinute`, `undoDepthAtEdit`, and the
undo-all check's `undone` and `reverts`), how late the run played its edits
(`loopDelayMs`; past 500 ms at the p90 its latencies read "not measurable",
`runTiming.ts`), the peer writes each merge crossed (`peerWritesCrossed`), and what designIQ's line merges
(`mergeTextsByLine` in `libs/shared`, the others in `src/testing/lineMerge.ts`)
and ours (`ourHost`: `mergeCrossingEditDerivingRoutes` before the host's gate) make of each
write the host dropped. `mergedWrites` checks each text the host merged with
`misplacedElements` (`src/testing/mergedModel.ts`) and shows a misplaced
element's texts. `landingOrder.ts` orders the edits by the text each landed in,
a person's delete of their own append never before it. It is skipped unless
`VITE_PEER_SIM=1`, so `test` never runs it; the nightly workflow
`.github/workflows/crossing-sim.yml` does (below). Run it from the repository
root on an otherwise idle machine, since a busy one delays its timers and
changes the crossings:

```bash
VITE_PEER_SIM=1 VITE_PEER_SIM_ONLY='^small-n4-P3s-ours-clustered$' VITE_PEER_SIM_SEEDS=1 \
  corepack yarn vitest run --project bpmn-webview-browser --silent=false \
  apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts
```

`corepack yarn workspace @miragon/bpmn-modeler-webview test:crossing` runs the
same file, with the same variables.

| Variable                    | Default             | Sets                                                                                                                                                                                                                                                                                   |
| --------------------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VITE_PEER_SIM_ONLY`        | every configuration | a regex on `<model>-n<people>-P<seconds between a peer's writes>s-<peer serializer>`, plus `-clustered` where the people work near each other; the baseline is `^(small\|medium500\|large2000)-n[24]-P(3\|10)s-ours$` (uniform targets), `^pairs$` runs the timing-free pairs of edits |
| `VITE_PEER_SIM_SEEDS`       | `1,2,3,4,5`         | the seeds, a list or a range as `0-30`, one run each per configuration                                                                                                                                                                                                                 |
| `VITE_PEER_SIM_DURATION_MS` | `60000`             | how long each run edits; a local edit comes every 3 s on average                                                                                                                                                                                                                       |
| `VITE_PEER_SIM_KINDS`       | `TIMED_MIX`         | the edit kinds, comma-separated; `rename` replays the rename-only runs measured before                                                                                                                                                                                                 |
| `VITE_PEER_SIM_MERGE`       | merge               | `0` has the host drop a crossing write, as IntelliJ does                                                                                                                                                                                                                               |
| `VITE_PEER_SIM_PAIR_MODELS` | `small`             | the pairs' models, comma-separated: `small`, `gateway`, `lanes`, `unnamed` (`src/__fixtures__/pairModels.ts`)                                                                                                                                                                          |
| `VITE_PEER_SIM_OUT`         | none                | a folder, relative to `apps/bpmn-webview`, that gets each run's result as `<config>-seed<seed>.json`, each pairs model's as `pairs-<model>.json`                                                                                                                                       |

Every merged label is judged against one bpmn-js that plays both edits
(`bothEditsPlayed.ts`, `labelBounds.ts`, ±1 px): `labelsOffPlay` calls a label
displaced where its centre x or its top is off, resized where only its size
is, unmatched where only the merge holds it and missing where only the play
does; `newFarLabels` names a label more than 20 px from its owner that neither
side had so (`labelTally.ts` counts them). A pair plays the peer's edit first
and a bend before a move, and its `ourHost+gate` tally counts what VS Code
writes. A timed run's merged write plays the local edits it carried
(`carriedEdits.ts`: made between the page's base and the write) on the peer's
text, and is not judged where a carried bend meets a peer's move of the flow's
end (`mergedLabels`, `counts.labelsDisplaced`, `labelsResized`,
`labelsUnmatched`, `labelsMissing`, `farLabels`). The line merge's labels are
report-only; the fuzz fails where a written merge goes unjudged or many cases
are skipped.

The pairs and the fuzz also fail on `elementMergeViolations`
(`crossingCriteria.ts`): a label the element merge wrote (`byElement` on the
merge, `path=element` in a row) off the play or far, a property of an element
both sides changed that a write lost or mixed (`propertyOutcomes.ts`,
`bothChangedVerdicts`; an entry without an id is known by its `name`, `key`,
`target` or `source`, an implementation, form or callee with its binding,
version and tenant is one property, a
route both re-drew is kept where it is the play's), and a written delete
against a change of one element. A pairs result holds the D, S and
different-elements lines (`pairLines.ts`); the pairs run the kinds move,
rename, append, flow label, bend, extension, documentation, attribute, label
move and property item, the gateway model with a property list and two
labelled flows.

`crossingEditFuzz.browser.spec.ts` (skipped unless `VITE_CROSSING_FUZZ=1`)
draws seeded crossing edits on a pool with lanes, labels, a gateway and a
sub-process, merges each as VS Code does (`mergeCrossingEditDerivingRoutes`, then
`admitMergedBpmn`) and judges each written merge the same way, plus undocked
connections and import warnings. `VITE_CROSSING_FUZZ_SEEDS` (`3037`),
`VITE_CROSSING_FUZZ_CASES` (`1000`) and `VITE_CROSSING_FUZZ_DUMP=1` (the four
texts of each flagged case); it logs `CROSSING_FUZZ_CASE` per flagged case and
`CROSSING_FUZZ_RESULT` per seed, and writes `fuzz-seed<seed>.json` under
`VITE_PEER_SIM_OUT`. A second test plays every delete against each other edit
of the element and of what the delete removes with it, both ways
(`CROSSING_FUZZ_DELETE_MODIFY`, `fuzz-delete-modify.json`). A third plays every
pair of property edits of one element (implementation, decision, callee, form
and their version bindings, a script edited by line, an event definition, a
rename, an attribute) on a model of its own, each side also setting another
start-tag attribute so the element merge decides
(`CROSSING_FUZZ_PROPERTY_EDITS`, `fuzz-property-edits.json`). On the element
merge's path the pairs judge a label against the play only, not as misplaced.
`test:crossing` runs both files.

`crossing-sim.yml` is not a required check. Each night it runs
`^(small|medium500)-n4-P3s-ours-clustered$` on seeds 1-3, the pairs on the
four pair models and the fuzz on seeds 1-3, each Monday the uniform baseline
of the three sizes on seeds 0-30, one runner per leg; `workflow_dispatch`
takes `only`, `seeds` and `duration-ms`.
`.github/scripts/crossing-sim-summary.mjs` writes the job summary from the
result files, which the run also uploads. A red run names its seed: replay it
locally with the command above.

Each result's `usedJSHeapSizeMB` is Chromium's `performance.memory`, which is
stale and bucketed in a plain run like the one above: do not read a flat figure
as "nothing leaks". It is precise only when Chromium starts with
`--enable-precise-memory-info` (`--js-flags=--expose-gc` makes the run collect
first), set for the measurement as `playwright({ launchOptions: { args } })`
in `packages/bpmn-modeler/vitest.aliases.ts` and not committed.

Four crossing specs run in every `test` with no variable, and each replays the
same way. The first two are seeded and log one result line; the other two run
fixed cases and log nothing.

- `peerChangeCrossingSteps.browser.spec.ts` (`PEER_STEPS_RESULT`): 28 steps
  from `planSteps` (`src/testing/crossingSchedule.ts`), every structural edit
  kind against every crossing kind. `holdPageWrites` and `holdPushes` on the
  emulated host force a crossing; `untilQuiescent` (`syncTiming.ts`) waits for
  the page to settle. Edits are made through bpmn-js (`applyLocalEdit`) and as
  a peer's text (`applyPeerEdit`, both in `crossingOps.ts`);
  `peerEditFidelity.browser.spec.ts` pins that the two change the same facts.
  `judgePlacement` (`placementOracle.ts`) reads the facts each edit must leave
  (`modelFacts.ts`), and the spec fails on `criteriaViolations`
  (`crossingCriteria.ts`). Every step ends in an import, so
  `importsClearingUndo` equals the steps; one closing local edit, held from
  the document, gives the undo-all of the C9 check something to undo
  (`undone` 1). `VITE_PEER_STEPS_SEEDS=1-20` runs more seeds.
- `crossingMergeEdits.browser.spec.ts` (`CROSSING_MERGE_RESULT`): random
  pairs of real edits on separate halves of a twin-task chain and the C8
  example, merged by `mergeCrossingEdit` and the emulated gate; every admitted
  merge must pass `misplacedFacts`. `VITE_CROSSING_MERGE_SEEDS` runs more
  seeds.
- `undoOwnStructuralEdit.browser.spec.ts`: an own replace, append or remove,
  then one of six peer cases, then an undo of all the page can undo, which must
  revert the own edit only (C9).
- `peerChangeWideCrossing.browser.spec.ts`: one page write, held with
  `holdPageWrites`, against 20 to 40 peer changes. An edit of each of six kinds
  must be kept; a clash on one property drops that edit only, with a notice
  that names it, and keeps the others of the sync.

A failing seed replays alone: its log line names the edits. To read why an
edit was judged lost, log `judgePlacement`'s `ops` with their `failed` facts.

A timed run takes its duration plus the boots, the settle and the judging:
one 60 s run on the small or the 500-node model took 66 to 70 s (measured on a
loaded machine). 600 local edits per configuration, about 30 runs of 60 s, take
about 35 minutes each; the 21 configurations take hours, so run them alone.

While a webview is live its own error listener takes every uncaught page
error, so Vitest fails no test on one: assert on `host.loggedErrors`, or on
`unhandledPageErrors()` where a spec expects other logged errors.

A defect not yet fixed stays as `it.fails`, named for what the editor should
do, beside a passing control that proves the spec reaches the path. A fix flips
its spec to `it`. Before keeping a new `it.fails`, run it once as `it` and read
the assertion: an `it.fails` also passes on a harness error.

Do not assume a public modeler object on `window`. The webview's development-only
translation recorder exposes `window.__injector` and `window.__harvested` and
substitutes English translation templates. These are diagnostic hooks, absent
from the production entry, and do not prove UI behavior. For
translation harvesting, follow [i18n](../i18n-translate/SKILL.md).

Report the preview URL, fixture/engine, mode, actions, observed results, and any
unverified host behavior. Keep screenshots in the ignored `.context/` directory
when available. For deeper debugging, start at `apps/bpmn-webview/src/main.ts`,
`src/composition/bootstrap.ts`, and `src/adapter/out/browserPreview/previewHost.ts` within that
app, or `packages/bpmn-modeler/src/index.ts` for package composition; consult
[bpmn-js](../bpmn-js/SKILL.md) for interaction internals.

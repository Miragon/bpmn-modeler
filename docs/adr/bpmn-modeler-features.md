# BPMN modeler features

- Status: accepted
- Last reviewed: 2026-12-25

## Context

Feature-level decisions inside `@miragon/bpmn-modeler` that are not part of its API, surface or
lifecycle contract, which are in [BPMN modeler](bpmn-modeler.md).

## Contents

- [Properties panel](#properties-panel)
- [Themes and locale](#themes-and-locale)
- [Linked form previews](#linked-form-previews)
- [Transaction boundaries](#transaction-boundaries)
- [Formatting and cleanup](#formatting-and-cleanup)
- [IDs from names](#ids-from-names)

## Decision

### Properties panel

An inlined `@miragon/bpmn-modeler-properties-panel` fork supplies the renderer, the neutral
provider, the mode filter and the custom-group registry. The upstream renderer and entries require
editing services and do not consistently propagate disabled state, so a disable-provider alone
cannot make them viewer-safe; DI stubs would leave enabled controls silently doing nothing and CSS
disabling would break keyboard access and selection.

- The fork keeps upstream provider/group contracts, resolves the command stack optionally and
  derives readonly from the absence of `modeling`; a final group transform disables all entries and
  removes add/remove actions, custom providers included.
- The mode filter runs at priority 10 after engine providers: Implement keeps their groups, Design
  keeps neutral and registered host-custom groups and removes engine entries. Camunda providers
  replace the timer and multi-instance groups wholesale, so those are omitted in tagged Design.
- While the kernel's editing lock holds, `EditingLockProvider` (priority 5, after the mode filter)
  applies the same readonly transform. The C7 and C8 modelers' upstream panel declares that its
  entries ignore `disabled`, so there each entry's own root is made `inert` as well, not wrapped,
  since a wrapper would make every entry a last child and change upstream's spacing. A group
  header's actions (the template group's Select and Applied menu) are inert on every panel, as
  no header action reads `disabled`, but not its section toggle, so sections still open and
  close; list item headers stay usable as well. The inline-scripting "Open script in editor"
  buttons are disabled. CSS gives those inputs the disabled look. Each lock change remounts the
  panel, because the FEEL and JSON fields read `disabled` only when they mount. The remount keeps
  the user's layout, selection (a label's element for a label), open list items and focus; a
  field the lock makes unreachable hands the focus to its list item's or section's toggle. A
  failed import first redraws the upstream panel on the root, so the view from before that import
  is the one brought back. List items keep their open state only in component state, so they are
  reopened by clicking their headers, read from upstream's class names. Cost: on C7 and C8 a
  locked value cannot be selected or copied and screen readers skip the entries, while the fork's
  disabled fields stay in the accessibility tree; the panel looks disabled at once, while the
  palette's disabled look waits for the banner (800 ms), since the remount cannot be delayed
  without leaving fields enabled. The valid text that ends the lock is a re-import, which leaves
  the focus on the canvas and keeps only what every re-import keeps (see
  [Editing across a re-import](editing-across-reimport.md)).
- A panel field that loses the focus commits only what the user entered. The panel library commits
  the trimmed text its control shows on every blur, and a control cannot show every stored value:
  a text input drops line breaks, a number input shows a text as empty. So a visit rewrote the
  model, and so did a focused field that an undo or a peer's change took out of the panel.
  `holdUneditedPanelBlur` in `modeler-browser` stops the blur event at the field unless the field
  still shows what was entered since it took the focus. It covers the forked and the upstream
  panel, element templates, the DRD panel and form-js, which bundles its own copy of the library.
  Rejected: a patch of the library, which does not reach npm consumers of our packages, and
  waiting for upstream, whose open fix covers line breaks only. Cost: it relies on the library
  committing in a `focusout` listener on the field itself and on `[data-entry-id]`; a field that
  needs the blur for something else, such as the definition search's list, must be a
  `role="combobox"`, an embedder's own fields included. Still open: an edit of a multi-line value
  in a single-line field loses its breaks, a typed text that is already applied is written back
  when a peer's change removes its focused field, and it keeps an edge space when an import
  redraws that field.
- Baseline is bpmn-js-properties-panel 5.65.0; engine group IDs and upstream assumptions need
  rechecking on dependency updates. Forked TSX uses the panel's vendored Preact and production JSX
  runtime. Preserve fork headers, `LICENSE-upstream`, package attribution and the shipped
  `THIRD_PARTY_NOTICES`.
- Upstream support for optional editing services and disabled propagation could remove most of the
  fork. Private-shape enforcement is in [Dependencies](dependencies.md#private-upstream-apis).
- On the editor pages the panel has a header, a slot for its title that a client may fill
  and a close button, and a collapsed panel shows an edge button at the canvas's top right
  instead of a toggle on the divider. Shift+P toggles the panel, anywhere outside text
  fields. The design's ⌘⇧P was rejected: it is the command palette in VS Code and Theia,
  whose webviews pass every key to the workbench, and IntelliJ resolves chords bound in its
  keymap before the page sees them.

### Themes and locale

Each instance's `ThemeController` sets `data-bpmn-theme="light" | "dark"` on the canvas
and panel roots; theme always engages and `automatic` is the default. Overlays mounted
outside those roots copy the attribute onto their own root. The host themes its page
chrome through the private `hostTheme` adapter in `libs/editor-chrome`, and a host root
theme must not override differently themed instances. The page chrome (page background,
panel divider, panel header and border, the edge button) lives in the hosts' page sheet,
`panelChrome.css`, not in the package: a client that loads a surface or feature sheet must
not get its page recoloured, and a `buildGuards` spec keeps the feature sheets free of page
and panel chrome rules. It reads the roles on `<html>`, where every host puts the page's
theme attribute, so one rule set serves both modelers in every mode. The cost: neither
package's legacy `dark-theme.css` paints the page dark. A destroyed instance ignores `setTheme` instead
of throwing, because a mode session forwards theme changes to the outgoing surface
while a recreate is in flight and then applies its current theme to the new surface.

The theme modes have one home, `SurfaceThemeMode` in `modeler-types`; the public
`ThemeMode`, DMN's `DmnThemeMode` and the host adapter's `HostThemeMode` are aliases of
it, so a new mode widens all three and the compiler names each place that must handle
it. Contrast follows the same pattern: `SurfaceContrast` (`"normal" | "high"`) with the
public aliases `ContrastMode` and `DmnContrastMode`. Because each alias puts a published
type in an inlined private library, each package's `publicApi.spec.ts` pins its public
name to the values, so an edit there fails the typecheck.

The same controller writes `data-bpmn-contrast="high"` next to the theme attribute when
an instance asks for high contrast (`contrast` option, `setContrast()`), on the same
roots and with the same destroyed-instance rule. A host maps its IDE's high contrast
theme to it; the package reads no host chrome. A mode session forwards it like the
theme and applies it to every surface it builds, since a consumer's factory may not
pass the new context field on.

The packages define semantic roles (`--modeler-*`: canvas, surface, plot, line, text,
interaction, status, radii, shadows) for their sheets and the libraries' variables
to read, defined once in `libs/modeler-browser/src/theme/` for both packages on
`[data-bpmn-theme]` and `[data-dmn-theme]`, so two instances on one page can differ. Their
values are neutral, bpmn-io-like, and the dark ones are greys of their own, never
`--vscode-*` colours: the canvas sets itself apart from the IDE on purpose (cost below).
The roles sit in `@layer modeler-roles`, so a theme sets them with any unlayered rule on
the instance roots, whatever its specificity, without a second attribute or a page-level
writer; a rule on `:root` does not reach them, because the roles are declared on the roots
themselves. The light base sits in one single-argument `:where()` per root attribute
(`:where([data-bpmn-theme]), :where([data-dmn-theme])`), so dark wins whichever sheet loads
last. Light and dark live in separate files
because the legacy split strips the scope: the light legacy sheet imports only the light
file, every dark sheet both, light first. The packages carry no brand value; a host that
wants one loads its own theme.

Every rule's rightmost compound carries its own key (a class, tag or attribute), never only a
multi-argument `:is()`/`:where()`, `:not()`, `*` or a bare pseudo-class. Chromium files a rule
under the key of its rightmost compound and tries a rule without one on every element at every
restyle; a large canvas has about 100k nodes and a drag restyles all of them five times. So a
list of targets is a selector list with one selector per target, each padded to the weight the
`:is()` gave it (a repeated class or a tag), and a rare state class stays a plain ancestor
(`.djs-shape.drop-not-ok .djs-visual > …`, diagram-js's own form), because a multi-argument
`:is()` in an ancestor gives Chromium's ancestor filter nothing to reject on. The theme
attributes stay on every root that carries them and no cascade layer is added, since embedders
override on `[data-bpmn-theme]`. The dark default paint keeps its `[style*=…]` match on
`[data-bpmn-theme="dark"]` in the published sheets, because a dark-only class would miss the
roots that embedders theme by the attribute alone. That match costs light too: Chromium files
it under `style`, which nearly every canvas node carries, and its ancestor filter hashes
attribute names, not values. So the host builds (bpmn and dmn webviews, Orca's editors) lead
each such selector with `.modeler-dark-paint:where(…)` (`gateDarkPaint`, `vite.shared.ts`), a
class `applyPageThemeScope` keeps on `<html>` while the page is dark, and fail on a
`[style*=…]` selector no dark root leads. A host page is dark exactly when its canvas is, since
every host sets the page scope and the instance theme from one callback. The cost: long
selector lists, where a new target joins each selector, and host CSS that differs from the
published CSS by that prefix. What no key matches exactly is allow-listed by the
[selector cost check](architecture-enforcement.md#css-selector-cost).

The canvas reads the roles through `libraryCanvas.css`, which maps the component variables
of diagram-js, bpmn-js, the DRD and transaction boundaries. A variable is mapped only where
the neutral light role equals bpmn-io's value, so the light canvas without a theme is
unchanged; specs check each fallback against the library's declaration and the resolved light.
Where no light role fits, the dark sheets set a private `--_modeler-dark-*` switch on the dark root that
every root resets, and the dark paint reads such a switch with the matched value as fallback, so
a light instance inside a dark one keeps the library's look. The switches resolve the roles on
the root, so a theme sets the roles there, not on an element inside it. Dark recolours bpmn-js's and
dmn-js's default paint by value in CSS (`[style*=…]`, `!important`), so a user's colour
survives; renderer defaults never follow the mode, so an exported SVG is byte-identical in
every mode (`canvasExport.browser.spec.ts`). Per-theme renderer defaults were rejected: the
export would turn dark. Token simulation's colour variables stay unmapped, because it reads
them once, caches them and writes some into the diagram. The dark chrome's `--dt-*` palette
derives from the roles; new rules read the roles. The cost of reading no `--vscode-*`: an IDE
contributes only the mode and contrast, so a custom dark theme's background and accent no
longer reach the canvas or the dark chrome, and the canvas no longer matches the editor
around it. The Miragon theme adds `miragonCanvas.css`, the design system's interaction shapes
(handles and lasso without an accent fill, a dashed danger edge for a refused drop, the
canvas painted in its ground in every mode); as package defaults they would change the
neutral look.

The properties panel reads the roles through the bpmn-io tokens: `libraryTheme.css` maps
`--bio-*` on a list of component roots, starting with the panel, its FEEL popup and its
tooltip, and each component's restyle adds its root, since a global mapping would recolour
components before their own restyle. The canvas's rules apply (a role only where the
neutral light value matches, `--_modeler-dark-*` switches otherwise), plus `--_modeler-contrast-*`
switches that raise the faint input edges and text in high contrast.
Floating chrome takes `--bio-surface` as the raised surface, the docked panel as the
surface. `--bio-text-on-primary` stays unmapped: it pairs with the interaction fill, a light
grey in the neutral dark. A few dark rules cover what the tokens miss (native fields,
CodeMirror's light syntax theme). The FEEL popup mounts in the canvas container, or in a
`feelPopupContainer` the controller themes as a root, so it always resolves its instance's
roles. The cost: a consumer who set `--bio-*` on
`.bio-theme-parent` must set the roles or raise specificity. The Miragon theme sets the other
tokens (`miragonLibraryTheme.css`) and the panel's brand shape (`miragonPanel.css`).

The chrome on the canvas is a set of islands on one grid (12px from the edges, a 40px row,
32px targets), whose look lives once in `libs/modeler-browser/src/theme/island.css`: the
palette is the first, the DRD's and the corner islands join its selector lists instead of
copying it. Their glass is two roles, `--modeler-chrome-opacity` and `--modeler-chrome-backdrop`,
neutral opaque and unblurred like bpmn-io's chrome; a theme makes them see-through only where the
canvas shows, because a backdrop filter also makes the island a containing block for fixed
children. diagram-js's palette tooltip is restyled, not replaced. `libraryChrome.css` maps
diagram-js's own chrome variables (palette, pad, popups, search, tooltip) on the BPMN and DRD
canvas root of a themed instance (an unthemed embedder keeps diagram-js's look), with the canvas's
rules (a role where the neutral light value matches, a `--_modeler-dark-chrome-*` switch otherwise),
and not the canvas's `--bio-*` tokens: that root is also token simulation's `.bts-container`, whose
`--token-simulation-*` it reads once and caches (its radii too, so the chrome sets its radii in its
own rules), and it holds bpmnlint's chrome, which reads `--bio-*` directly; both are themed with
their own restyle. One mapping departs from bpmn-io's light value on purpose: its faintest grey
reads the subtle text role, because it misses 4.5:1 as text. The append menu and the
template chooser map their tokens onto the roles on their overlay root, so they lost their dark
sheets. The Miragon theme adds `miragonChrome.css` (an edged light tooltip, the shortcut on the
canvas colour, edged popups). The cost: the published package's palette and popups change shape
for every embedder, palette 12px from the edge with 32px entries.

The canvas corners and the islands in them are their own topic, [Canvas corners](canvas-corners.md).
Token simulation's cached colours stay unmapped, so its tokens stay bpmn-io blue. A warning mark
reads `--modeler-warning-strong`, because the brand's amber misses 3:1 as a mark on white.

The font roles (`--modeler-font`, `--modeler-font-mono`) are the exception: they have no
neutral value, because one would replace each library's own font (diagram-js popups, the
properties panel, dmn-js tables). `libraryFonts.css` maps each library's font variable to
them with that library's default as the fallback, and a spec checks each variable's
fallback against the library's sheet. It doubles the library's class to win whatever the load
order, so a consumer who set one of these variables on the library class must set the
role instead or raise specificity. Fonts inherit, so a role set on the page root (hosts
put the theme attribute on `<html>`) also reaches overlays mounted on `<body>`. Canvas
labels keep bpmn-js's and dmn-js's own font: they are measured in JS, and an exported
SVG must not depend on a font its reader may lack. That departs from the design
system's Geist canvas on purpose.

Our hosts load the Miragon one, `miragonModelerTheme.css` in `libs/editor-chrome`: the
BPMN and DMN webviews (and through them IntelliJ and Theia) and the Orca plugin. It sets
the roles from the brand tokens the add-ons view also uses, and the font roles to Geist
and Geist Mono, which it ships self-hosted (OFL-1.1). Orca copies their licence into its
plugin; VS Code, Theia and IntelliJ carry it through the add-ons view's licences, which
ship the same fonts. Unlike that page, whose host writes one page-level `data-cd-theme`,
every modeler instance themes itself, so the theme reads a copy of the tokens keyed on the
instance attributes (`data-bpmn-theme`, `data-dmn-theme`, the contrast ones), derived from
the vendored file by `scripts/derive-modeler-brand-tokens.mjs` and re-derived by a spec.
The copy keeps only tokens and drops what an attribute cannot express (`system`,
`::selection`); dark follows the attribute in print too, like the packages' own dark
sheets. The cost: a token release needs the script run after the copy. Hosts put the theme
attribute on `<html>` too, so the page carries the tokens of its own mode. The hosts map
the IDE's high contrast theme to `contrast` (`followHostContrast` in
`libs/editor-chrome`); IntelliJ adds VS Code's high contrast body classes for it, Orca
reports none.

Author dark overrides once, scoped under the attribute; the main stylesheet combines
them with the upstream light base and the unscoped legacy light/dark sheets are derived
by stripping that scope. The light base imports each plugin's own stylesheet at the
pinned version, never another package's prebuilt copy (bpmn-js's `diagram-js.css`),
which is frozen at that package's build and drifts from the JS we run (#1670); an
architecture test rejects such imports. Mirroring an existing `#theme-link` remains a
supported silent fallback, since removing it would break existing consumers, and
authoring two theme sources would invite drift. The attribute/custom-property approach
also avoids newer CSS color features across IDE browsers.

Locale uses the shared page-global i18n singleton with the local extras overlay. The
designer and engine modeler register translation; the viewer has no locale option or
built-in TranslateModule (diff labels use i18n and a host may inject translation).
Independent instance themes do not imply independent locales.

### Linked form previews

Only the optional, protocol-free anchored `formPreview` capability is public: embedders must not
acquire the IDE protocol or form-js. The modeler owns selection and dismissal; the webview alone
owns form-js and the accessible nonmodal chrome. Both hosts read fresh *saved* bytes through the
core's saved-file resolution, never unsaved editor state (cost: unsaved form changes are not
shown). Unsupported components are rejected rather than widening the CSP, and form actions are
blocked. Optional policy hooks on `FormPreviewPort` let a host turn automatic previews off
without losing manual preview; omitted hooks keep backward compatibility, and the shared default
lives in publishable `modeler-types`. Persistence follows
[host settings ownership](intellij-bridge.md#host-replicated-state), and policy changes
preserve explicit previews and deliberate dismissal. The preview sits right of the selected task
and its context pad, clamped to the canvas; stable task association wins over avoiding overlap
with diagram elements. The index cannot tell missing from malformed JSON, so feedback names both.

Enforced by the [service](../../libs/modeler-core/src/navigation/service/FormPreviewService.spec.ts),
[reducer](../../libs/model-navigation/src/domain/formPreviewState.spec.ts),
[webview](../../apps/bpmn-webview/src/adapter/out/formPreview.spec.ts) and
[browser](../../packages/bpmn-modeler/src/formPreview.browser.spec.ts) tests.

### Transaction boundaries

C7 surfaces render `camunda-transaction-boundaries` as HTML overlays, on by default
through `showTransactionBoundaries`. Upstream 2.0.0 does not make `show()` idempotent:
its `elements.changed` handler (an anonymous closure no wrapper can replace) runs
`hide()` + `show()`, so every edit removes and re-adds the overlay of every boundary in
the diagram. Debouncing would still rebuild every overlay once per edit, and an
incremental update from `event.elements` misses the former endpoints of deleted or
reconnected flows.

- The facade calls `show()`/`hide()` from `setSettings()` only when
  `showTransactionBoundaries` is present and differs from the service's `active` state,
  and shows the boundaries after every import (`loadDiagram()`, `newDiagram()`) because
  `diagram.clear` drops the overlays. This reaches npm consumers too: settings that
  arrive more than once no longer duplicate overlays.
- A Yarn patch in the root `resolutions` replaces the rebuild with a diffed sync: on
  every change it recomputes all marks in plain JS and touches overlays only for shapes
  whose marks or plane changed (a plane change re-adds its overlays, since Overlays
  re-checks plane visibility only on add, `root.set` and viewbox changes).
  Classification, placement and HTML stay as upstream ships them.
- The marks keep the upstream 2.0 geometry but are Miragon blue (`--cd-ui-interaktion`:
  #335DE5 light, #6B8AFF dark), set through `--transaction-boundary-background-color` in
  `engineModelerWithoutElementTemplates.css` and the dark theme. Red read as an error, and the same colour now
  renders in bpmn-modeler, diagit, slidev-addon-diagram-js and the bpmnlint-rules docs.
  The package has no `--cd-ui-*` tokens, so the two hex values are duplicated here.
- The patch covers only hosts built here. `camunda-transaction-boundaries` is external
  in `@miragon/bpmn-modeler`, so npm consumers keep the per-edit rebuild until upstream
  fixes it. The patched-version constraint in `yarn.config.cjs` fails a bump until the
  patch is dropped or regenerated, the
  [equivalence spec](../../packages/bpmn-modeler/src/transactionBoundaries.browser.spec.ts)
  compares marks after edits, undos and redos with a full render, and the edit-burst pin
  in the [large-model counter spec](../../packages/bpmn-modeler/src/largeModelCounters.browser.spec.ts)
  fails if the patch stops applying. Drop the patch once upstream ships the fix.

### Formatting and cleanup

Wrap the exactly pinned `bpmn-auto-layout` 2.0.0-alpha.2 behind a `LayoutEngine` port that returns
geometry. The adapter takes XML but returns shape bounds and waypoints, never replacement XML: the
engine rebuilds DI from scratch, and applying only returned geometry preserves elements it omits and
avoids resetting the command stack through `importXML`. The semantic alpha was chosen over the older
grid engine because it handles pools, lanes, artifacts and labels; a custom engine would cost
substantial work and elkjs is a large generic engine without BPMN semantics. The port contains the
alpha dependency and permits a later replacement or worker adapter. Cost: an XML parse and layout
work on the webview's main thread, visible on large diagrams.

- Apply through `modeling.*` calls nested in one `layout.apply` handler's `preExecute` (one undo
  entry), suppressing child-recursive moves, automatic connection layout, attachment movement and
  label moves that would modify the planned geometry a second time. The plan moves each external
  label, except a resized shape's: bpmn-js moves that one on `shape.resize` and has no hint to stop
  it, so the plan leaves it out rather than undoing it.
- Outcomes are a taxonomy the package owns: unsupported surfaces and empty diagrams are refused,
  `ENGINE_FAILED`, `APPLY_FAILED`, and `DIAGRAM_CHANGED` for an intervening edit, import, clear or
  destroy. The document revision is captured before the asynchronous export and verified after it
  and after layout, because relative deltas cannot safely apply to a changed diagram. `format()`
  resolves an outcome rather than rejecting, and `layout.formatted` reports it through one path
  (published as `onFormatted`). Concurrent format requests join one run.
- Cleanup is a separate, confirmed operation with an explicit failed outcome, and findings are
  recomputed before applying. Reachability and references come from moddle descriptors, not a
  hand-maintained property list that could mark valid elements for deletion. Formatting changes DI;
  cleanup deliberately changes the model.
- There is no format-on-save or spacing option (a full relayout must be explicit and the engine has
  no options), and formatting/cleanup stay outside `StableModelerSurface`.

The [real-model integration suite](../../libs/bpmn-layout/src/composition/integration.spec.ts) checks
semantic preservation and undo with a headless DOM that uses real matrix arithmetic and positive
text metrics, not inert layout stubs.

### IDs from names

Users want technical IDs that read like the element names. The Camunda Modeler plugin
rename-technical-ids runs as a [workspace plugin](bpmn-plugins.md), but no host can trigger it, it
renames with one undo step per element and it offers no review (#2339). The `libs/element-ids`
diagram-js library, inlined like the layout library, proposes and applies the IDs on the modeler and
the designer: names and IDs are engine-neutral.

- Spell an ID as the bundled rule `@miragon/rules/element-id-naming` checks it (by default
  `serviceTask_checkStock`; a process keeps its name only), so a generated ID never breaks the rule; a
  style setting would let IDs and lint drift apart. The library takes the rule's
  `ElementIdConvention` through a narrow `IdConvention` port, because the package keeps lint code out
  of its root and design entries; `createElementIdConvention` on the `/lint` subpath builds it, and a
  surface created with that module takes its Miragon defaults, so a host without a `.bpmnlintrc`
  reader (Orca) spells IDs as the others do. The core resolves the rule's options from the document's `.bpmnlintrc`, with what it extends, through
  the resolver `NodeBpmnLinter` lints with ([BPMN linting](bpmn-linting.md#linting)), and sends them
  as `ElementIdConventionQuery` whether or not linting runs.
- `proposeIds` keeps every proposal unique against all IDs the candidates do not give up (other model
  elements, DI, labels, planes) and counts an ID with a counter as following its name, so a second run
  changes nothing; a candidate that keeps its ID, an unnamed one too, holds it first. `orderRenames`
  orders the steps so none claims an ID still held, sending a cycle through one temporary ID; DI and
  label IDs follow through the same ordering.
- One `elementIds.rename` handler with only `preExecute`, like `layout.apply`, makes the rename one
  undo step. Element IDs change through `updateProperties`, a pool's process through
  `updateModdleProperties` plus `id.updateClaim`; a DI ID that still reads `<element ID>_di` and a
  label's registry ID follow. An empty selection runs no command, since it would still leave an undo
  step.
- The review belongs to the hosts, not the module: a panel in the canvas sits in the area bpmn-io
  owns, while each host has a native place for a list of pending changes. The module offers only a
  contract and no review UI, not even as a fallback. `proposeElementIds(unchecked?)` lists the rows
  (`ElementIdRow`: the current and new ID, kind, status, a counter flag, the element to reveal and
  whether the row starts unchecked, so a host derives its set from the rows) for
  an unchecked set the host keeps, recomputed from the live diagram on every call;
  `renameElementIds(unchecked)` applies the checked ones; `setElementIdSettings({ followName?,
  convention?, openReview? })` hands "Review all IDs…" under the ID field to the host's panel, and
  without one the link is not offered. VS Code and IntelliJ draw the rows natively
  ([host integrations](architecture-and-hosts.md#host-integrations)).
- IDs follow names and types only when a host opts in (`elementIdsFollowName`, and
  `DesignerOptions.elementIdSettings` for a designer a mode switch builds): in the name change's
  `postExecute` and in `shape.replace`'s `postExecuted` below bpmn-js' priority 1500, one undo for
  both. Only an ID that bpmn-js or a template gave the element's kind, or one generated from the old
  name and type, follows; `Invoice_1` was typed by someone. The random token is the bundled
  `no-generated-ids` rule's (six to eight characters, a letter and a digit), so nothing follows that the
  rule calls deliberate; the rule accepts any prefix and flags `Invoice_1`, which only the user renames,
  since its prefix is no kind's. A process ID is the deployment key, which
  the rule leaves out for the same reason: it never follows and starts unchecked in a review.

IDs in other files do not follow (call activities, a Camunda 8 process ID, tests, workers), and an open
inline-script editor keeps the old ID; both are documented, not detected. Naming IDs at creation from
lint rules (#1648) is complementary. The library's table-driven
[rule specs](../../libs/element-ids/src/domain/proposals.spec.ts) and the
[browser spec](../../packages/bpmn-modeler/src/elementIds.browser.spec.ts), which checks references,
DI, labels, one undo, swaps, pools, collapsed sub-processes and the designer, enforce it.

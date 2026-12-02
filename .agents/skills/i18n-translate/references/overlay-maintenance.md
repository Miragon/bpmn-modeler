# Overlay maintenance: harvesting & pruning the key set

The local overlay (`libs/bpmn-i18n-extras/`) is generated against **runtime truth**, not a static
dictionary diff. Read this when you need to *add or remove overlay keys*. Translating existing values is
covered by the main SKILL.md and needs none of this.

## Why the key set is not hand-authored

A string earns a place in the overlay only when the running modeler actually asks to `translate()` that
exact string **and** the shared `@miragon/bpmn-modeler-i18n` library has no entry for it. Keys compare
exactly because the translator does: the properties panel asks for `Service Task`, which renders English
beside a shared `Service task`. Everything else is dead by definition: most often a legacy spelling modern
bpmn-js / the properties panel has since renamed (e.g. `Business Key` → `Business key`), which the editor
never requests anymore. Hand-adding keys reintroduces exactly this rot, which is why the files are `GENERATED`
and guarded.

## Files

- `libs/bpmn-i18n-extras/tools/harvested.json`: every template the running Camunda-7 modeler passed to
  `translate()`, captured with the harvest driver. The authoritative needed-key set.
- `libs/bpmn-i18n-extras/tools/harvested-merge.json`: the keys of the merge view's texts, which no
  browser driver reaches. `apps/bpmn-webview/src/domain/mergeTextsTranslated.spec.ts` asks every merge
  text once and fails until the record is current; rewrite it with
  `corepack yarn vitest run --project bpmn-webview apps/bpmn-webview/src/domain/mergeTextsTranslated.spec.ts -u`,
  the command its note names.
- `libs/bpmn-i18n-extras/tools/harvested-diff.json` and `harvested-dmn-diff.json`: the keys of the BPMN
  and DMN diff panes' texts, recorded by
  `apps/bpmn-webview/src/domain/diffTextsHarvest.spec.ts` and
  `apps/dmn-webview/src/domain/diffTextsHarvest.spec.ts`, which fail until the records are current;
  rewrite them with `-u` on those specs as for the merge record. Both take the shared diff views' keys
  from `DIFF_VIEW_KEYS` (`@miragon/bpmn-modeler-types`), which `libs/modeler-browser/src/diff/adapter/in/diffViewKeys.spec.ts` checks against
  what the legend and side label translate; a pane's own text is added to its record spec by hand.
- `libs/bpmn-i18n-extras/tools/harvested-modeler-features.json`: the keys of the modeler package's
  features no browser driver reaches, recorded by `packages/bpmn-modeler/src/featureTextsHarvest.spec.ts`.
  It mounts the mode strip with a recording translator, asks the popup-menu annotations of every surface
  for their `translatableTexts()`, and reads the `*_KEYS` lists the element template chooser, the append
  menu, the ID-from-name links, the definition search and the model navigation export beside their texts
  constants. `harvested-form-preview.json` holds the linked form preview's `FORM_PREVIEW_KEYS`, recorded by
  `apps/bpmn-webview/src/domain/formPreviewTextsHarvest.spec.ts`. A new text of these features goes into
  its texts constant, never inline into `translate()`; rewrite the record with `-u` on its spec.
- `libs/bpmn-i18n-extras/tools/harvest-drain.js`: the browser-side driver that exercises the editor
  (palette, context pad, replace/append/create menus, linting) and walks the properties panel across a
  broad set of C7 elements and implementation configs.
- `libs/bpmn-i18n-extras/tools/record-harvest.mjs`: adds a driver's drained keys to its record and
  rewrites it through `harvestRecord`, keeping the note. Never edit a record by hand:
  `harvestRecord.spec.ts` fails on any other shape.
- `libs/bpmn-i18n-extras/tools/build-overlay.mjs`: prunes every registered overlay dictionary against the
  harvests + the shared library. Keeps a key only when the shared library lacks it **and** a harvest
  recorded it, plus a small `SOURCE_ONLY` allowlist for strings the harvest driver structurally can't reach
  (script-lock).
- `libs/bpmn-i18n-extras/src/harvestRecord.ts`, `src/harvestedKeys.ts` and
  `src/sourceOnlyKeys.ts`: the one home of the harvest file list and the record's
  shape (`harvestRecord`, which every recording spec writes through from the test-only entry
  `@miragon/bpmn-modeler-i18n-extras/testing`), the harvest union and `SOURCE_ONLY`. `src/harvestNote.ts`
  builds a spec-written record's note from the running test, so no spec spells its own path or project.
  The builder and the guard specs import them; change a rule there, never in a copy.
- `libs/bpmn-i18n-extras/tools/README.md`: the authoritative, up-to-date version of this workflow. Prefer
  it if it disagrees with this file.

## Refreshing the overlay

```bash
# 1. Run the dev webview (its dev entry wires the harvest recorder).
corepack yarn workspace @miragon/bpmn-modeler-webview serve

# 2. In the page console (or via Playwright browser_evaluate), load and run the
#    driver, then add the harvested set to harvested.json:
#      (paste harvest-drain.js) ; await window.__harvestDrain()
#      copy(JSON.stringify([...window.__harvested]))
pbpaste | bun libs/bpmn-i18n-extras/tools/record-harvest.mjs harvested.json

# 3. Prune (dry run, then write):
bun libs/bpmn-i18n-extras/tools/build-overlay.mjs
bun libs/bpmn-i18n-extras/tools/build-overlay.mjs --write

# 4. Re-verify.
corepack yarn vitest run --project bpmn-i18n-extras
corepack yarn format --loglevel warn
```

The recorder seam lives in `libs/editor-chrome/src/diagnostics/adapter/in/harvestRecorder.ts`, wired only under
`import.meta.env.DEV` in `apps/bpmn-webview/src/main.ts` (tree-shaken out of production builds).

## The `SOURCE_ONLY` allowlist

Some strings the webview genuinely emits come from a call site no harvest driver or recording spec
reaches; `src/sourceOnlyKeys.ts` lists them with the reason each one stays. These cannot appear in
`harvested.json`, so `overlayNeeded` would wrongly flag them as dead. They are allowlisted in `SOURCE_ONLY`
in `src/sourceOnlyKeys.ts`, the one set that both `tools/build-overlay.mjs` and `src/overlayNeeded.spec.ts`
import. If you add a genuinely needed modeler-internal string the harvest can't reach, add it there and
nowhere else. A text of a view a spec records goes into that view's texts constant and record instead
(`tools/README.md` lists the recording specs). A key stays listed while another view's harvest records
it, since that harvest does not reach its own call site.

## The overlay is temporary debt

As the shared library grows, residual overlay keys become redundant. `overlayScope.spec.ts` enforces the
cleanup: the moment the shared library ships a key the overlay still defines, the test fails and names the
keys to delete from `src/languages/*`. The end state is an empty overlay. Do not fight this: cover strings
upstream in the shared library when you can, and let the guards retire the local copies.

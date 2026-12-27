// The package's JS subpaths. The lib build and the bundle and declaration checks read
// it; buildGuards.spec.ts pins the export map and the tsconfig paths to it.
export const PUBLISHED_ENTRIES = [
    ".",
    "./diff",
    "./lint",
    "./viewer",
    "./design",
    "./mode",
    "./plugins",
    "./kernel",
    "./features/align-to-origin",
    "./features/append-menu",
    "./features/camunda7",
    "./features/camunda8",
    "./features/clipboard",
    "./features/code-link",
    "./features/copy-as-image",
    "./features/create-append-anything",
    "./features/definition-search",
    "./features/drilldown-fit",
    "./features/element-ids",
    "./features/element-templates",
    "./features/executable-fix",
    "./features/flow-navigation",
    "./features/grid",
    "./features/i18n",
    "./features/layout",
    "./features/minimap",
    "./features/model-navigation",
    "./features/native-copy-paste",
    "./features/neutral-panel",
    "./features/outline",
    "./features/outside-change-marks",
    "./features/peer-presence",
    "./features/popup-menu-annotations",
    "./features/properties-panel",
    "./features/readonly-model-navigation",
    "./features/readonly-token-simulation",
    "./features/token-simulation",
    "./features/transaction-boundaries",
];

// The package's stylesheet subpaths and the dist files they name; buildGuards.spec.ts pins the
// export map to them, since the smoke only resolves the keys the manifest still has.
export const PUBLISHED_STYLESHEETS = {
    "./styles.css": "bpmn-modeler.css",
    "./viewer.css": "viewer.css",
    "./design.css": "design.css",
    "./mode.css": "mode.css",
    "./light-theme.css": "lightTheme.css",
    "./dark-theme.css": "darkTheme.css",
    "./kernel.css": "kernel.css",
    "./features/append-menu.css": "features/append-menu.css",
    "./features/camunda7.css": "features/camunda7.css",
    "./features/camunda8.css": "features/camunda8.css",
    "./features/definition-search.css": "features/definition-search.css",
    "./features/element-ids.css": "features/element-ids.css",
    "./features/element-templates.css": "features/element-templates.css",
    "./features/minimap.css": "features/minimap.css",
    "./features/model-navigation.css": "features/model-navigation.css",
    "./features/neutral-panel.css": "features/neutral-panel.css",
    "./features/outside-change-marks.css": "features/outside-change-marks.css",
    "./features/peer-presence.css": "features/peer-presence.css",
    "./features/properties-panel.css": "features/properties-panel.css",
    "./features/readonly-model-navigation.css": "features/readonly-model-navigation.css",
    "./features/readonly-token-simulation.css": "features/readonly-token-simulation.css",
    "./features/token-simulation.css": "features/token-simulation.css",
    "./features/transaction-boundaries.css": "features/transaction-boundaries.css",
};

export const distName = (subpath) => (subpath === "." ? "index" : subpath.slice(2));

export const sourcePath = (subpath) => `src/${distName(subpath)}.ts`;

/** `features/readonly-token-simulation.ts` (or `.js`) is named after `readonlyTokenSimulationFeature.ts`. */
export function factoryFileOf(entry) {
    const kebab = entry.slice(entry.lastIndexOf("/") + 1).replace(/\.[jt]s$/, "");
    return `${kebab.replace(/-([a-z0-9])/g, (_dash, next) => next.toUpperCase())}Feature.ts`;
}

/** `tokenSimulationFeature.ts` keeps its accessor in `tokenSimulationAccessor.ts`, anywhere in its folder. */
export function accessorFileOf(factoryFile) {
    return factoryFile
        .slice(factoryFile.lastIndexOf("/") + 1)
        .replace(/Feature\.ts$/, "Accessor.ts");
}

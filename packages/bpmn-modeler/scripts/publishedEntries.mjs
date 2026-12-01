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
};

export const distName = (subpath) => (subpath === "." ? "index" : subpath.slice(2));

export const sourcePath = (subpath) => `src/${distName(subpath)}.ts`;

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
];

export const distName = (subpath) => (subpath === "." ? "index" : subpath.slice(2));

export const sourcePath = (subpath) => `src/${distName(subpath)}.ts`;

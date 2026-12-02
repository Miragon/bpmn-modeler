export interface ImportEdge {
    readonly from: string;
    readonly specifier: string;
    readonly typeOnly: boolean;
    readonly line: number;
    /** Set when the specifier is relative and resolves to a file of the tree. */
    readonly to?: string;
}

export interface ImportGraph {
    readonly files: readonly string[];
    readonly edges: readonly ImportEdge[];
}

export const RESOLUTION_SUFFIXES: readonly string[] = [
    ".ts",
    ".tsx",
    "/index.ts",
    "/index.tsx",
    "",
];

export function resolveWithSuffixes(base: string, known: ReadonlySet<string>): string | undefined {
    return RESOLUTION_SUFFIXES.map((suffix) => `${base}${suffix}`).find((candidate) =>
        known.has(candidate),
    );
}

/** A gap here silently drops an edge from every rule that walks the graph. */
export function unresolvedRelativeImports(
    graph: ImportGraph,
    assetExtensions: readonly string[],
): ImportEdge[] {
    return graph.edges.filter(
        ({ specifier, to }) =>
            isRelative(specifier) &&
            to === undefined &&
            !assetExtensions.some((extension) => specifier.endsWith(extension)),
    );
}

export function isRelative(specifier: string): boolean {
    return specifier.startsWith(".");
}

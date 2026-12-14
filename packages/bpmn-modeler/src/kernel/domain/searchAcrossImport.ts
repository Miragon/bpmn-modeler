/** What an open search pad held when an import cleared the diagram. */
export interface HeldSearch {
    readonly query: string;
    /** The result the user arrowed or hovered to. */
    readonly preselectedId?: string;
    /** The plane, selection and viewbox Escape returns to: the ones before the search. */
    readonly rootId?: string;
    readonly selectedIds: readonly string[];
}

/** What the re-imported diagram holds for the search, once the query ran on it. */
export interface ReimportedSearch {
    readonly resultIds: readonly string[];
    /** The planes in the canvas's order; the import opens on the first. */
    readonly rootIds: readonly string[];
    readonly elementIds: ReadonlySet<string>;
}

/** The pad's state on the re-imported diagram. */
export interface SearchAfterImport {
    readonly preselectId?: string;
    readonly rootId?: string;
    readonly selectedIds: readonly string[];
    readonly restoresViewbox: boolean;
}

export function searchAcrossImport(
    _held: HeldSearch,
    _reimported: ReimportedSearch,
): SearchAfterImport {
    return { selectedIds: [], restoresViewbox: false };
}

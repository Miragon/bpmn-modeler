import { restoresViewboxOn } from "./planeViewbox";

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
    readonly preselectId: string | undefined;
    readonly rootId: string | undefined;
    readonly selectedIds: readonly string[];
    readonly restoresViewbox: boolean;
}

/**
 * The peer wins, and an id that is gone is dropped quietly: a query is not an
 * edit, so nothing is lost. The held result stays preselected while it is still
 * one, else the first. Without its plane Escape returns to the one the import
 * opens on, and leaves the view where the search put it.
 */
export function searchAcrossImport(
    held: HeldSearch,
    reimported: ReimportedSearch,
): SearchAfterImport {
    const { resultIds, rootIds, elementIds } = reimported;
    const rootId = rootIds.find((id) => id === held.rootId) ?? rootIds[0];
    return {
        preselectId: resultIds.find((id) => id === held.preselectedId) ?? resultIds[0],
        rootId,
        selectedIds: held.selectedIds.filter((id) => elementIds.has(id)),
        restoresViewbox: restoresViewboxOn(held.rootId, rootId),
    };
}

/** The list items a panel showed open for one element when an import cleared the diagram. */
export interface OpenListItems {
    readonly elementId: string;
    readonly entryIds: readonly string[];
}

/** A panel update after the clear; no element id for several elements. */
export interface PanelUpdateAfterClear {
    readonly elementId: string | undefined;
    readonly isRoot: boolean;
    /** Until the import is done, the panel still shows the diagram the clear removed. */
    readonly importDone: boolean;
}

export type ListItemsStep =
    | { readonly kind: "reopen"; readonly entryIds: readonly string[] }
    | { readonly kind: "wait" }
    | { readonly kind: "forget" };

/**
 * What a clear keeps: the list items open for the single element the panel shows,
 * and those of a reopen for that element that has not run yet.
 */
export function listItemsAtClear(
    shownElementId: string | undefined,
    openEntryIds: readonly string[],
    notYetReopened: OpenListItems | undefined,
): OpenListItems | undefined {
    if (shownElementId === undefined) {
        return undefined;
    }
    const pending = notYetReopened?.elementId === shownElementId ? notYetReopened.entryIds : [];
    const entryIds = [...new Set([...openEntryIds, ...pending])];
    return entryIds.length > 0 ? { elementId: shownElementId, entryIds } : undefined;
}

/**
 * What a panel update after the clear does with the list items it kept: the import
 * shows the root before the view's selection comes back, so only another element
 * ends the wait.
 */
export function listItemsOnPanelUpdate(
    kept: OpenListItems,
    update: PanelUpdateAfterClear,
): ListItemsStep {
    if (!update.importDone) {
        return { kind: "wait" };
    }
    if (update.elementId === kept.elementId) {
        return { kind: "reopen", entryIds: kept.entryIds };
    }
    return update.isRoot ? { kind: "wait" } : { kind: "forget" };
}

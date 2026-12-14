/** The list items a panel showed open for one element when an import cleared the diagram. */
export interface OpenListItems {
    readonly elementId: string;
    readonly entryIds: readonly string[];
}

/** The element a panel update after the import shows; no id for several elements. */
export interface ShownPanelElement {
    readonly elementId: string | undefined;
    readonly isRoot: boolean;
}

export type ListItemsStep =
    | { readonly kind: "reopen"; readonly entryIds: readonly string[] }
    | { readonly kind: "wait" }
    | { readonly kind: "forget" };

/**
 * What a panel update after an import does with the list items kept at its clear:
 * the import shows the root before the view's selection comes back, so only another
 * element ends the wait.
 */
export function listItemsOnPanelUpdate(
    kept: OpenListItems,
    shown: ShownPanelElement,
): ListItemsStep {
    if (shown.elementId === kept.elementId) {
        return { kind: "reopen", entryIds: kept.entryIds };
    }
    return shown.isRoot ? { kind: "wait" } : { kind: "forget" };
}

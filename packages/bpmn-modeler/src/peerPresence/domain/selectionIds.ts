/** designIQ passes on no more. */
export const MAX_SHARED_SELECTION = 50;

export interface SelectedElement {
    readonly id: string;
    /** What the element lies in; only a plane lies in nothing. */
    readonly parent?: unknown;
    readonly labelTarget?: { readonly id: string } | null;
}

/**
 * The ids a selection is shared under, which are the model's own: a label stands for its
 * element, and a plane, whose id only the diagram knows, for nothing. Each id comes once, in
 * the order selected, up to {@link MAX_SHARED_SELECTION}.
 */
export function selectionIds(selected: readonly SelectedElement[]): string[] {
    const ids = selected
        .filter(({ parent }) => parent !== undefined && parent !== null)
        .map(({ id, labelTarget }) => labelTarget?.id ?? id);
    return [...new Set(ids)].slice(0, MAX_SHARED_SELECTION);
}

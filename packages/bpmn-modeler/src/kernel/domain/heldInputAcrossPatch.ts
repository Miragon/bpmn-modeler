/** The elements one kind of input the user holds acts on, for a patch of the canvas to spare. */
export type HeldElements =
    { readonly kind: "elements"; readonly ids: readonly string[] } | { readonly kind: "unknown" };

export const HOLDS_NOTHING: HeldElements = { kind: "elements", ids: [] };

/** Input that cannot say what it acts on, or that any change ends. */
export const HOLDS_UNKNOWN: HeldElements = { kind: "unknown" };

export function holdsElements(_ids: readonly string[]): HeldElements {
    return HOLDS_UNKNOWN;
}

/**
 * Whether a patch may change the canvas under the input the user holds: only
 * when it touches none of the elements that input acts on. Input on a touched
 * element, or input that cannot say what it holds, takes the full import, which
 * carries it across.
 */
export function patchSparesHeldInput(
    _touchedIds: ReadonlySet<string>,
    _held: readonly HeldElements[],
): boolean {
    return false;
}

/** The elements one kind of input the user holds acts on, for a patch of the canvas to spare. */
export type HeldElements =
    | { readonly kind: "elements"; readonly ids: readonly string[] }
    /** Input on what these elements hold but the canvas does not draw, such as a script open in a tab. */
    | { readonly kind: "heldProperties"; readonly ids: readonly string[] }
    | { readonly kind: "unknown" };

export const HOLDS_NOTHING: HeldElements = { kind: "elements", ids: [] };

/** Input that cannot say what it acts on, or that any change ends. */
export const HOLDS_UNKNOWN: HeldElements = { kind: "unknown" };

export function holdsElements(ids: readonly string[]): HeldElements {
    return { kind: "elements", ids };
}

export function holdsHeldPropertiesOf(ids: readonly string[]): HeldElements {
    return { kind: "heldProperties", ids };
}

/** What a patch changes: the elements it touches, and those whose held properties it changes. */
export interface TouchedByPatch {
    readonly ids: ReadonlySet<string>;
    readonly holdingIds: ReadonlySet<string>;
}

/**
 * Whether a patch may change the canvas under the input the user holds: only
 * when it touches none of the elements that input acts on. Input on a touched
 * element, or input that cannot say what it holds, takes the full import, which
 * carries it across.
 */
export function patchSparesHeldInput(
    touched: TouchedByPatch,
    held: readonly HeldElements[],
): boolean {
    return held.every((input) => {
        if (input.kind === "unknown") return false;
        const ids = input.kind === "elements" ? touched.ids : touched.holdingIds;
        return !input.ids.some((id) => ids.has(id));
    });
}

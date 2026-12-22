/** The elements one kind of input the user holds acts on, for a patch of the canvas to spare. */
export type HeldElements =
    | {
          readonly kind: "elements";
          readonly ids: readonly string[];
          /**
           * The elements of the canvas it keeps besides, such as what a drag
           * hovers over: they may change, but another one in their place would
           * leave the input on an element the canvas lacks.
           */
          readonly remembered: readonly unknown[];
      }
    /** Input on what these elements hold but the canvas does not draw, such as a script open in a tab. */
    | { readonly kind: "heldProperties"; readonly ids: readonly string[] }
    | { readonly kind: "unknown" };

export const HOLDS_NOTHING: HeldElements = { kind: "elements", ids: [], remembered: [] };

/** Input that cannot say what it acts on, or that any change ends. */
export const HOLDS_UNKNOWN: HeldElements = { kind: "unknown" };

export function holdsElements(
    ids: readonly string[],
    remembered: readonly unknown[] = [],
): HeldElements {
    return { kind: "elements", ids, remembered };
}

export function holdsHeldPropertiesOf(ids: readonly string[]): HeldElements {
    return { kind: "heldProperties", ids };
}

/** What a patch changes: the elements it touches, those whose held properties it changes and those it takes off the canvas. */
export interface TouchedByPatch {
    readonly ids: ReadonlySet<string>;
    readonly holdingIds: ReadonlySet<string>;
    /** Whether `element` leaves the canvas, another one in its place or not. */
    drops(element: unknown): boolean;
}

/**
 * Whether a patch may change the canvas under the input the user holds: only
 * when it touches none of the elements that input acts on and drops none it
 * remembers. Input on a touched element, or input that cannot say what it holds, takes the full import, which
 * carries it across.
 */
export function patchSparesHeldInput(
    touched: TouchedByPatch,
    held: readonly HeldElements[],
): boolean {
    return held.every((input) => {
        if (input.kind === "unknown") return false;
        if (input.kind === "heldProperties") {
            return !input.ids.some((id) => touched.holdingIds.has(id));
        }
        return (
            !input.ids.some((id) => touched.ids.has(id)) &&
            !input.remembered.some((element) => touched.drops(element))
        );
    });
}

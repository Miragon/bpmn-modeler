const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null;

/** Whether `value` is an element of the canvas, not one of the model. */
export const isDiagramElement = (value: unknown): value is { readonly id: string } =>
    isObject(value) && typeof value.id === "string" && "businessObject" in value;

const isModelElement = (value: Record<string, unknown>): boolean => typeof value.$type === "string";

const isPlain = (value: object): boolean =>
    [Object.prototype, null].includes(Object.getPrototypeOf(value));

// Contexts nest elements in arrays and plain objects (hints, old properties) a few levels deep.
const DEPTH = 6;

/**
 * Every element of the canvas or the model that a command's or a drag's
 * context names, each once and without the elements it leads to.
 */
export function* namedIn(
    value: unknown,
    depth = 0,
    seen = new Set<object>(),
): Generator<Record<string, unknown>> {
    if (!isObject(value) || seen.has(value) || depth > DEPTH) return;
    seen.add(value);
    if (isDiagramElement(value) || isModelElement(value)) {
        yield value;
    } else if (Array.isArray(value) || isPlain(value)) {
        for (const child of Object.values(value)) yield* namedIn(child, depth + 1, seen);
    }
}

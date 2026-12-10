/** A diagram element, as a command's context holds it. */
export interface CommandElement {
    readonly id: string;
    readonly businessObject?: unknown;
}

function asElement(value: unknown): CommandElement | undefined {
    return typeof value === "object" &&
        value !== null &&
        typeof (value as { id?: unknown }).id === "string"
        ? (value as CommandElement)
        : undefined;
}

function firstOf(value: unknown): unknown {
    return Array.isArray(value) ? value[0] : undefined;
}

/** The element a command's context names, by the keys bpmn-js's and diagram-js's handlers use. */
export function commandContextElement(context: unknown): CommandElement | undefined {
    if (typeof context !== "object" || context === null) {
        return undefined;
    }
    const { element, shape, connection, elements, shapes } = context as Record<string, unknown>;
    return (
        asElement(element) ??
        asElement(shape) ??
        asElement(connection) ??
        asElement(firstOf(elements)) ??
        asElement(firstOf(shapes))
    );
}

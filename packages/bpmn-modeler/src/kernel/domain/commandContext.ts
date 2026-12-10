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

/** What a refused command would drop of the user's typing. */
export type RefusedTyping =
    | { readonly kind: "noTyping" }
    /** A label commit of the text it opened with, as diagram-js sends for a resized label. */
    | { readonly kind: "unchangedLabel" }
    /** `text` is `undefined` when the user cleared the label. */
    | { readonly kind: "typedLabel"; readonly text: string | undefined };

const UPDATE_LABEL = "element.updateLabel";

/**
 * @param currentLabel The label the element shows before the command.
 * @param labelEditorOpen Whether the label editor is open, so the label is its commit
 *   rather than a rename by code.
 */
export function typingRefusedBy(
    command: unknown,
    context: unknown,
    currentLabel: string | undefined,
    labelEditorOpen: boolean,
): RefusedTyping {
    if (
        !labelEditorOpen ||
        command !== UPDATE_LABEL ||
        typeof context !== "object" ||
        context === null
    ) {
        return { kind: "noTyping" };
    }
    const { newLabel } = context as { newLabel?: unknown };
    const typed = typeof newLabel === "string" ? newLabel : "";
    if (typed === (currentLabel ?? "")) {
        return { kind: "unchangedLabel" };
    }
    return { kind: "typedLabel", text: typed === "" ? undefined : typed };
}

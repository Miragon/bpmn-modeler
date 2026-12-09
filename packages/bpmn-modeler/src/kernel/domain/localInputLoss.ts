/** Input of the user's that an import of an outside change dropped. */
export interface LocalInputLoss {
    readonly kind: "panelInput";
    readonly elementId?: string;
    readonly field?: string;
    readonly text?: string;
}

// A host log can end up in a bug report, so a long value is not written in full.
const MAX_QUOTED_LENGTH = 80;

function quoted(text: string | undefined): string | undefined {
    if (text === undefined) {
        return undefined;
    }
    const line = text.replace(/\s*\n\s*/g, " ");
    return line.length > MAX_QUOTED_LENGTH
        ? `"${line.slice(0, MAX_QUOTED_LENGTH - 1)}…"`
        : `"${line}"`;
}

/** The line a host logs for `loss`. */
export function localInputLossWarning({ elementId, field, text }: LocalInputLoss): string {
    const target = field === undefined ? "the properties panel" : `the ${field} field`;
    const of = elementId === undefined ? "" : ` of ${elementId}`;
    return `Dropped ${quoted(text) ?? "input"} typed into ${target}${of}: the diagram was re-imported before it was applied`;
}

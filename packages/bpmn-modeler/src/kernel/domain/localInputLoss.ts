/** Input of the user's that an import of an outside change dropped. */
export interface LocalInputLoss {
    readonly kind: "panelInput" | "labelEdit" | "gesture";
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

function inputTarget({ kind, field }: LocalInputLoss): string {
    if (kind === "labelEdit") {
        return "the label";
    }
    return field === undefined ? "the properties panel" : `the ${field} field`;
}

/** The line a host logs for `loss`. */
export function localInputLossWarning(loss: LocalInputLoss): string {
    const of = loss.elementId === undefined ? "" : ` of ${loss.elementId}`;
    const reason = "the diagram was re-imported before it was applied";
    if (loss.kind === "gesture") {
        const on = loss.elementId === undefined ? "" : ` on ${loss.elementId}`;
        return `Dropped a gesture${on}: ${reason}`;
    }
    return `Dropped ${quoted(loss.text) ?? "input"} typed into ${inputTarget(loss)}${of}: ${reason}`;
}

import { carriedDragWords } from "./dragAcrossImport";

/** Input of the user's that an import of an outside change dropped. */
export type LocalInputLoss = PanelInputLoss | GestureLoss;

interface PanelInputLoss {
    readonly kind: "panelInput";
    readonly elementId?: string;
    readonly field?: string;
    readonly text?: string;
}

/** A drag the import ended: its element is gone or changed, or no rule knows the drag. */
interface GestureLoss {
    readonly kind: "gesture";
    /** The drag's diagram-js event prefix. */
    readonly drag: string;
    readonly elementId?: string;
    /** The element is still there but can no longer take the drag. */
    readonly changed?: boolean;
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

function panelInputWarning({ elementId, field, text }: PanelInputLoss): string {
    const target = field === undefined ? "the properties panel" : `the ${field} field`;
    const of = elementId === undefined ? "" : ` of ${elementId}`;
    return `Dropped ${quoted(text) ?? "input"} typed into ${target}${of}: the diagram was re-imported before it was applied`;
}

function gestureWarning({ drag, elementId, changed }: GestureLoss): string {
    if (elementId === undefined) {
        return `Ended your "${drag}" drag: the diagram was re-imported while it ran`;
    }
    const gesture = carriedDragWords(drag) ?? `"${drag}" drag of`;
    const reason = changed
        ? `the re-imported diagram changed ${elementId}`
        : `the re-imported diagram no longer has ${elementId}`;
    return `Ended your ${gesture} ${elementId}: ${reason}`;
}

/** The line a host logs for `loss`. */
export function localInputLossWarning(loss: LocalInputLoss): string {
    return loss.kind === "gesture" ? gestureWarning(loss) : panelInputWarning(loss);
}

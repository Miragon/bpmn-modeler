import { carriedDragWords } from "./dragAcrossImport";

/** Input of the user's that an import of an outside change dropped. */
export type LocalInputLoss = PanelInputLoss | GestureLoss | LabelEditLoss;

interface PanelInputLoss {
    readonly kind: "panelInput";
    readonly elementId?: string;
    readonly field?: string;
    readonly text?: string;
    readonly reason: "reimported" | "failed";
}

/** A drag the import ended. */
interface GestureLoss {
    readonly kind: "gesture";
    /** The drag's diagram-js event prefix. */
    readonly drag: string;
    readonly elementId?: string;
    /** Its element is gone or can no longer take the drag, the re-import failed, or no rule knows the drag. */
    readonly reason: "gone" | "changed" | "failed" | "unknownDrag";
}

/** Text typed into a label editor that the import closed and could not reopen. */
interface LabelEditLoss {
    readonly kind: "labelEdit";
    readonly elementId: string;
    readonly text: string;
    /** The element is gone, a peer changed its label, or the re-import failed. */
    readonly reason: "gone" | "changed" | "failed";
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

const FAILED = "the re-import failed";

function goneReason(elementId?: string): string {
    return `the re-imported diagram no longer has ${elementId}`;
}

function changedReason(elementId?: string): string {
    return `the re-imported diagram changed ${elementId}`;
}

const PANEL_INPUT_REASONS = {
    reimported: "the diagram was re-imported before it was applied",
    failed: FAILED,
} as const satisfies Record<PanelInputLoss["reason"], string>;

function panelInputWarning({ elementId, field, text, reason }: PanelInputLoss): string {
    const target = field === undefined ? "the properties panel" : `the ${field} field`;
    const of = elementId === undefined ? "" : ` of ${elementId}`;
    return `Dropped ${quoted(text) ?? "input"} typed into ${target}${of}: ${PANEL_INPUT_REASONS[reason]}`;
}

const GESTURE_REASONS = {
    gone: goneReason,
    changed: changedReason,
    failed: () => FAILED,
    unknownDrag: () => "the diagram was re-imported while it ran",
} as const satisfies Record<GestureLoss["reason"], (elementId?: string) => string>;

function gestureWarning({ drag, elementId, reason }: GestureLoss): string {
    const gesture =
        elementId === undefined
            ? `"${drag}" drag`
            : `${carriedDragWords(drag) ?? `"${drag}" drag of`} ${elementId}`;
    return `Ended your ${gesture}: ${GESTURE_REASONS[reason](elementId)}`;
}

const LABEL_EDIT_REASONS = {
    gone: goneReason,
    changed: () => "the re-imported diagram changed that label",
    failed: () => FAILED,
} as const satisfies Record<LabelEditLoss["reason"], (elementId: string) => string>;

function labelEditWarning({ elementId, text, reason }: LabelEditLoss): string {
    return `Dropped ${quoted(text)} typed into the label of ${elementId}: ${LABEL_EDIT_REASONS[reason](elementId)}`;
}

/** The line a host logs for `loss`. */
export function localInputLossWarning(loss: LocalInputLoss): string {
    switch (loss.kind) {
        case "gesture":
            return gestureWarning(loss);
        case "labelEdit":
            return labelEditWarning(loss);
        case "panelInput":
            return panelInputWarning(loss);
    }
}

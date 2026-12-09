import { carriedDragWords } from "./dragAcrossImport";
import type { ImportOutcome } from "./importOutcome";

/** Input of the user's that an import of an outside change dropped. */
export type LocalInputLoss = PanelInputLoss | GestureLoss | LabelEditLoss;

interface PanelInputLoss {
    readonly kind: "panelInput";
    readonly elementId?: string;
    readonly field?: string;
    readonly text?: string;
    readonly reason: ImportOutcome;
}

/** A drag the import ended. */
type GestureLoss = LostElementGesture | FailedImportGesture | UnknownGesture;

interface EndedGesture {
    readonly kind: "gesture";
    /** The drag's diagram-js event prefix. */
    readonly drag: string;
}

/** A drag's element that is gone or can no longer take the drag. */
export interface LostElement {
    readonly elementId: string;
    readonly reason: "gone" | "changed";
}

interface LostElementGesture extends EndedGesture, LostElement {}

interface FailedImportGesture extends EndedGesture {
    readonly reason: "failed";
    readonly elementId?: string;
}

/** No rule knows the drag, so it is not known which element it held. */
interface UnknownGesture extends EndedGesture {
    readonly reason: "unknownDrag";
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

function goneReason(elementId: string): string {
    return `the re-imported diagram no longer has ${elementId}`;
}

function changedReason(elementId: string): string {
    return `the re-imported diagram changed ${elementId}`;
}

const PANEL_INPUT_REASONS = {
    imported: "the diagram was re-imported before it was applied",
    failed: FAILED,
} as const satisfies Record<ImportOutcome, string>;

function panelInputWarning({ elementId, field, text, reason }: PanelInputLoss): string {
    const target = field === undefined ? "the properties panel" : `the ${field} field`;
    const of = elementId === undefined ? "" : ` of ${elementId}`;
    return `Dropped ${quoted(text) ?? "input"} typed into ${target}${of}: ${PANEL_INPUT_REASONS[reason]}`;
}

function gestureReason(loss: GestureLoss): string {
    switch (loss.reason) {
        case "gone":
            return goneReason(loss.elementId);
        case "changed":
            return changedReason(loss.elementId);
        case "failed":
            return FAILED;
        case "unknownDrag":
            return "the diagram was re-imported while it ran";
    }
}

function gestureWarning(loss: GestureLoss): string {
    const elementId = loss.reason === "unknownDrag" ? undefined : loss.elementId;
    const gesture =
        elementId === undefined
            ? `"${loss.drag}" drag`
            : `${carriedDragWords(loss.drag) ?? `"${loss.drag}" drag of`} ${elementId}`;
    return `Ended your ${gesture}: ${gestureReason(loss)}`;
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

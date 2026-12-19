import { FAILED, goneReason, quoted } from "./lossWording";
import { clampedRange, type TextRange } from "./textRange";

/** What an open label editor held when an import cleared the diagram. */
export interface HeldLabelEdit {
    readonly elementId: string;
    /** The label the editor opened with. */
    readonly startText: string;
    /** The editor's text, not trimmed: a trailing space is part of what the user typed. */
    readonly typedText: string;
    readonly caret?: TextRange;
}

/** Text typed into a label editor that the import closed and could not reopen. */
export interface LabelEditLoss {
    readonly kind: "labelEdit";
    readonly elementId: string;
    readonly text: string;
    /** The element is gone, a peer changed its label, or the re-import failed. */
    readonly reason: "gone" | "changed" | "failed";
}

/** What the re-imported diagram holds for the edited element. */
export type ReimportedLabel =
    | { readonly kind: "found"; readonly label: string }
    | { readonly kind: "gone" }
    | { readonly kind: "failed" };

export type LabelEditAcrossImport =
    | { readonly kind: "reopen"; readonly text: string; readonly caret: TextRange }
    | { readonly kind: "drop"; readonly loss?: LabelEditLoss };

/**
 * The peer wins on the same element: a label it changed, or an element it removed,
 * drops what the user typed. A failed import drops it too, rather than reopening
 * the editor on a half-drawn diagram.
 */
export function labelEditAcrossImport(
    held: HeldLabelEdit,
    reimported: ReimportedLabel,
): LabelEditAcrossImport {
    if (reimported.kind === "found" && reimported.label === held.startText) {
        return {
            kind: "reopen",
            text: held.typedText,
            caret: clampedRange(held.caret, held.typedText.length),
        };
    }
    // The editor commits its text trimmed, so only a trimmed difference is lost.
    const committed = held.typedText.trim();
    const kept =
        committed === held.startText ||
        (reimported.kind === "found" && committed === reimported.label);
    if (kept) {
        return { kind: "drop" };
    }
    return {
        kind: "drop",
        loss: {
            kind: "labelEdit",
            elementId: held.elementId,
            text: committed,
            reason: reimported.kind === "found" ? "changed" : reimported.kind,
        },
    };
}

const LABEL_EDIT_REASONS = {
    gone: goneReason,
    changed: () => "the re-imported diagram changed that label",
    failed: () => FAILED,
} as const satisfies Record<LabelEditLoss["reason"], (elementId: string) => string>;

/** The line a host logs for a dropped label edit. */
export function labelEditWarning({ elementId, text, reason }: LabelEditLoss): string {
    return `Dropped ${quoted(text)} typed into the label of ${elementId}: ${LABEL_EDIT_REASONS[reason](elementId)}`;
}

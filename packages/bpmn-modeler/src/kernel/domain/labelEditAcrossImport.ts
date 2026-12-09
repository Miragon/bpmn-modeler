import type { LocalInputLoss } from "./localInputLoss";

/** A selection in the editor's text as character offsets; a caret when both are equal. */
export interface TextRange {
    readonly start: number;
    readonly end: number;
}

/** What an open label editor held when an import cleared the diagram. */
export interface HeldLabelEdit {
    readonly elementId: string;
    /** The label the editor opened with. */
    readonly startText: string;
    /** The editor's text, not trimmed: a trailing space is part of what the user typed. */
    readonly typedText: string;
    readonly caret?: TextRange;
}

/** What the re-imported diagram holds for the edited element. */
export type ReimportedLabel =
    | { readonly kind: "found"; readonly label: string }
    | { readonly kind: "gone" }
    | { readonly kind: "failed" };

export type LabelEditAcrossImport =
    | { readonly kind: "reopen"; readonly text: string; readonly caret: TextRange }
    | { readonly kind: "drop"; readonly loss?: LocalInputLoss };

function clamp(caret: TextRange | undefined, length: number): TextRange {
    const start = Math.min(caret?.start ?? length, length);
    return { start, end: Math.max(start, Math.min(caret?.end ?? length, length)) };
}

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
            caret: clamp(held.caret, held.typedText.length),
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

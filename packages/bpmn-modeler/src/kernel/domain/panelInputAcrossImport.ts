import type { ImportOutcome } from "./importOutcome";
import { FAILED, goneReason, quoted } from "./lossWording";
import { clampedRange, type TextRange } from "./textRange";

/** Panel input an import dropped. */
export interface PanelInputLoss {
    readonly kind: "panelInput";
    readonly elementId?: string;
    readonly field?: string;
    readonly text?: string;
    /**
     * It could not be put back, the re-import failed, the element is gone, or a
     * peer changed that field.
     */
    readonly reason: ImportOutcome | "gone" | "changed";
}

/** Input waiting in a focused panel field when an import cleared the diagram. */
export interface HeldPanelInput {
    readonly elementId: string;
    readonly field: string;
    /** The field's text before the input, as the editor showed it; unknown when it could not tell. */
    readonly startText?: string;
    /** The field's text, not trimmed: a trailing space is part of what the user typed. */
    readonly typedText: string;
    /** The value the dropped call carried, which a loss names. */
    readonly droppedText?: string;
    readonly selection?: TextRange;
}

/** What the re-imported diagram's panel shows for the held field. */
export type ReimportedPanelField =
    | { readonly kind: "found"; readonly text: string }
    | { readonly kind: "gone" }
    | { readonly kind: "fieldGone" }
    /** The user moved on, new input waits, or the panel did not draw the field. */
    | { readonly kind: "unreadable" }
    | { readonly kind: "failed" };

export type PanelInputAcrossImport =
    | { readonly kind: "putBack"; readonly text: string; readonly selection: TextRange }
    | { readonly kind: "drop"; readonly loss?: PanelInputLoss };

function dropped(
    held: HeldPanelInput,
    reason: "imported" | "failed" | "gone" | "changed",
): PanelInputAcrossImport {
    return {
        kind: "drop",
        loss: {
            kind: "panelInput",
            elementId: held.elementId,
            field: held.field,
            text: held.droppedText ?? held.typedText,
            reason,
        },
    };
}

/**
 * The peer wins on the same field: a field it changed, removed with its element or
 * left out drops what the user typed. The conflict is decided on the field alone,
 * so a peer's change to another field of the element keeps the input.
 */
export function panelInputAcrossImport(
    held: HeldPanelInput,
    reimported: ReimportedPanelField,
): PanelInputAcrossImport {
    switch (reimported.kind) {
        case "failed":
        case "gone":
            return dropped(held, reimported.kind);
        case "fieldGone":
            return dropped(held, "changed");
        case "unreadable":
            return dropped(held, "imported");
        case "found":
            break;
    }
    if (held.startText === undefined) {
        return dropped(held, "imported");
    }
    if (reimported.text === held.startText) {
        return held.typedText === held.startText
            ? { kind: "drop" }
            : {
                  kind: "putBack",
                  text: held.typedText,
                  selection: clampedRange(held.selection, held.typedText.length),
              };
    }
    return held.typedText === reimported.text ? { kind: "drop" } : dropped(held, "changed");
}

export type PanelFocusAcrossImport =
    { readonly kind: "focus"; readonly selection: TextRange } | { readonly kind: "none" };

/** A focused field with nothing waiting gets the focus back only once the panel drew it again. */
export function panelFocusAcrossImport(
    selection: TextRange | undefined,
    reimported: ReimportedPanelField,
): PanelFocusAcrossImport {
    return reimported.kind === "found"
        ? { kind: "focus", selection: clampedRange(selection, reimported.text.length) }
        : { kind: "none" };
}

/** The focused panel field when an import cleared the diagram, with the input it held. */
export interface HeldPanelField {
    readonly elementId: string;
    readonly field: string;
    readonly selection: TextRange;
    readonly inPopup: boolean;
    /** None when the field only had the focus. */
    readonly input?: HeldPanelInput;
}

/** A field as the editor read it before its cancel. */
export interface FocusedPanelField {
    readonly elementId?: string;
    readonly fieldId: string;
    readonly text: string;
    readonly selection: TextRange;
    readonly inPopup: boolean;
}

/** A call the cancel dropped, as the editor described it. */
export interface DroppedPanelCall {
    readonly origin?: {
        readonly elementId?: string;
        readonly fieldId?: string;
        readonly startText?: string;
    };
    readonly text?: string;
}

/** The field whose input goes back after an import, and what else it drops. */
export interface HeldAcrossImport<D> {
    readonly held?: HeldPanelField;
    /** A field still waiting from an earlier import that a newly focused field replaced. */
    readonly superseded?: HeldPanelField;
    readonly others: readonly D[];
}

/**
 * Only the focused field's input can go back: the editor knows its text and caret.
 * Its last dropped call names the value; an entry can debounce twice, so earlier
 * calls of the same field are not dropped again. The field focused now wins over
 * one still waiting from an earlier import, which carries over when none is focused.
 */
export function heldPanelField<D extends DroppedPanelCall>(
    focused: FocusedPanelField | undefined,
    dropped: readonly D[],
    earlier?: HeldPanelField,
): HeldAcrossImport<D> {
    const elementId = focused?.elementId;
    if (!focused || elementId === undefined) {
        return { held: earlier, others: dropped };
    }
    const ofField = (call: D): boolean =>
        call.origin?.elementId === elementId && call.origin.fieldId === focused.fieldId;
    const fieldCalls = dropped.filter(ofField);
    const last = fieldCalls[fieldCalls.length - 1];
    const held: HeldPanelField = {
        elementId,
        field: focused.fieldId,
        selection: focused.selection,
        inPopup: focused.inPopup,
        input: last && {
            elementId,
            field: focused.fieldId,
            startText: last.origin?.startText,
            typedText: focused.text,
            droppedText: last.text,
            selection: focused.selection,
        },
    };
    return { held, superseded: earlier, others: dropped.filter((call) => !ofField(call)) };
}

/** A dropped call that cannot go back into a field. */
export function droppedPanelCallLoss(
    call: DroppedPanelCall,
    outcome: ImportOutcome,
): PanelInputLoss {
    return {
        kind: "panelInput",
        elementId: call.origin?.elementId,
        field: call.origin?.fieldId,
        text: call.text,
        reason: outcome,
    };
}

const PANEL_INPUT_REASONS = {
    imported: () => "the diagram was re-imported before it was applied",
    failed: () => FAILED,
    gone: goneReason,
    changed: () => "the re-imported diagram changed that field",
} as const satisfies Record<PanelInputLoss["reason"], (elementId: string) => string>;

/** The line a host logs for dropped panel input. */
export function panelInputWarning({ elementId, field, text, reason }: PanelInputLoss): string {
    const target = field === undefined ? "the properties panel" : `the ${field} field`;
    const of = elementId === undefined ? "" : ` of ${elementId}`;
    const why = PANEL_INPUT_REASONS[reason](elementId ?? "the element");
    return `Dropped ${quoted(text) ?? "input"} typed into ${target}${of}: ${why}`;
}

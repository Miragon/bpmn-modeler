const PAGE_EDITS = ["labelEdit", "panelInput", "gesture", "command"] as const;
const PAGE_EDIT_LOSS_REASONS = ["outsideChange", "importFailed", "commandFailed"] as const;

/**
 * An edit of the user's that the page lost before it reached its document: a
 * label being typed, panel input or a drag that an import of an outside change
 * replaced or a failed re-import ended, or a command that threw.
 */
export interface PageEditLoss {
    readonly edit: (typeof PAGE_EDITS)[number];
    readonly reason: (typeof PAGE_EDIT_LOSS_REASONS)[number];
    readonly elementId?: string;
    /** The name the user saw while editing. */
    readonly elementName?: string;
    /** What the user typed, where the edit was text. */
    readonly text?: string;
}

function isOneOf<T extends string>(values: readonly T[], value: unknown): value is T {
    return (values as readonly unknown[]).includes(value);
}

/** A loss read from a page's message, which crossed a JSON channel; `undefined` when it is none. */
export function readPageEditLoss(value: unknown): PageEditLoss | undefined {
    if (typeof value !== "object" || value === null) {
        return undefined;
    }
    const { edit, reason, elementId, elementName, text } = value as Record<string, unknown>;
    if (!isOneOf(PAGE_EDITS, edit) || !isOneOf(PAGE_EDIT_LOSS_REASONS, reason)) {
        return undefined;
    }
    return {
        edit,
        reason,
        ...(typeof elementId === "string" && { elementId }),
        ...(typeof elementName === "string" && { elementName }),
        ...(typeof text === "string" && { text }),
    };
}

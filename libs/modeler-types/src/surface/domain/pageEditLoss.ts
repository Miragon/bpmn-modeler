/** The input of the user's an import can drop. */
export const LOST_INPUT_EDITS = ["labelEdit", "panelInput", "gesture"] as const;
/** Why an import dropped it: an outside change replaced it, or the re-import failed. */
export const LOST_INPUT_REASONS = ["outsideChange", "importFailed"] as const;

interface LostEditDetail {
    readonly elementId?: string;
    /** The name the user saw while editing. */
    readonly elementName?: string;
    /** What the user typed, where the edit was text. */
    readonly text?: string;
}

/** A label being typed, panel input or a drag that an import of an outside change replaced or a failed re-import ended. */
export interface LostInput extends LostEditDetail {
    readonly edit: (typeof LOST_INPUT_EDITS)[number];
    readonly reason: (typeof LOST_INPUT_REASONS)[number];
}

/** A command the kernel stopped because it threw. */
export interface StoppedEdit extends LostEditDetail {
    readonly edit: "command";
    readonly reason: "commandFailed";
}

/** An edit the canvas refused while it is read-only because the document cannot be read. */
export interface RefusedEdit extends LostEditDetail {
    readonly edit: "refusedEdit";
    readonly reason: "documentUnreadable";
    /** The label the user typed: only a refused label commit carries text. */
    readonly text?: string;
}

/** An edit of the user's that the page lost before it reached its document. */
export type PageEditLoss = LostInput | StoppedEdit | RefusedEdit;

type FixedPairLoss = Exclude<PageEditLoss, LostInput>;

/** The one reason each loss that is not lost input carries, by its edit. */
export const FIXED_LOSS_REASONS = {
    command: "commandFailed",
    refusedEdit: "documentUnreadable",
} as const satisfies { readonly [Loss in FixedPairLoss as Loss["edit"]]: Loss["reason"] };

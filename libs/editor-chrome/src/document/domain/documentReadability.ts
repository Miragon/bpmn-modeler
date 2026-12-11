import { type EditingLockReason, isUnreadableText } from "@miragon/bpmn-modeler-types/domain";

/** Why the page cannot read its document; the BPMN import guard's rejection is this cause too. An emptied document comes next. */
export type UnreadableCause = "unreadableText";

export type ReadabilityChange =
    | { readonly kind: "becameUnreadable"; readonly cause: UnreadableCause }
    | { readonly kind: "becameReadable" };

/**
 * Whether the page can read its host document. Imports are serialised and
 * folded to the newest text, so a rejection always concerns the newest one,
 * and no revision is needed here.
 */
export class HostDocumentReadability {
    private unreadable: UnreadableCause | undefined;

    get isUnreadable(): boolean {
        return this.unreadable !== undefined;
    }

    /** `undefined` when the page could not read the text before either. */
    textRejected(cause: UnreadableCause): ReadabilityChange | undefined {
        if (this.unreadable !== undefined) {
            return undefined;
        }
        this.unreadable = cause;
        return { kind: "becameUnreadable", cause };
    }

    /** `undefined` when the page could read the text before too. */
    textImported(): ReadabilityChange | undefined {
        if (this.unreadable === undefined) {
            return undefined;
        }
        this.unreadable = undefined;
        return { kind: "becameReadable" };
    }
}

/** The cause when an import failed on its text, `undefined` when the editor itself failed. */
export function unreadableCauseOf(error: unknown): UnreadableCause | undefined {
    return isUnreadableText(error) ? "unreadableText" : undefined;
}

const LOCK_REASON: Record<UnreadableCause, EditingLockReason> = {
    unreadableText: "documentUnreadable",
};

export function lockReasonOf(cause: UnreadableCause): EditingLockReason {
    return LOCK_REASON[cause];
}

/** A typing peer flips the text valid and invalid; the banner waits so it does not flicker. */
export const READ_ONLY_BANNER_DELAY_MS = 800;

/** When the banner shows: after the delay, or at once when the user tried to edit. */
export function readOnlyBannerDueAt(enteredAt: number, refusedAt?: number): number {
    const due = enteredAt + READ_ONLY_BANNER_DELAY_MS;
    return refusedAt === undefined ? due : Math.min(due, refusedAt);
}

export interface ReadOnlyBannerTexts {
    readonly message: string;
    /** Announced once the document is readable again, after the banner was shown. */
    readonly returned: string;
}

// An import listener that throws after the guard accepted a text can still blank the
// canvas, so the banner does not promise the last diagram.
const BANNER_TEXTS: Record<UnreadableCause, ReadOnlyBannerTexts> = {
    unreadableText: {
        message:
            "This file isn't a valid BPMN diagram right now. The diagram is read-only until the text is valid again.",
        returned: "The diagram can be edited again.",
    },
};

/** Every text the banner passes to translate, for the i18n harvest. */
export const READ_ONLY_BANNER_KEYS: readonly string[] = Object.values(BANNER_TEXTS).flatMap(
    (texts) => [texts.message, texts.returned],
);

/** The English source texts; the page translates them. */
export function readOnlyBannerTexts(cause: UnreadableCause): ReadOnlyBannerTexts {
    return BANNER_TEXTS[cause];
}

import { type EditingLockReason, isUnreadableText } from "@miragon/bpmn-modeler-types/domain";

/** Why the page cannot read its document; the BPMN import guard's rejection is `unreadableText`. */
export type UnreadableCause = "unreadableText" | "emptyDocument";

export type ReadabilityChange =
    | { readonly kind: "becameUnreadable"; readonly cause: UnreadableCause }
    | { readonly kind: "causeChanged"; readonly cause: UnreadableCause }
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

    /** `undefined` when the page could not read the text before either, for the same cause. */
    textRejected(cause: UnreadableCause): ReadabilityChange | undefined {
        const before = this.unreadable;
        if (before === cause) {
            return undefined;
        }
        this.unreadable = cause;
        return before === undefined
            ? { kind: "becameUnreadable", cause }
            : { kind: "causeChanged", cause };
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

const EMPTY_DOCUMENT = "emptyDocument";

/**
 * A host text that is blank: the host sets up a new file before it sends one,
 * so a blank text is a document someone emptied. Told apart by its `code`,
 * since an `instanceof` fails across bundles.
 */
export function emptyDocument(): Error {
    return Object.assign(new Error("The document is empty."), { code: EMPTY_DOCUMENT } as const);
}

function isEmptyDocument(error: unknown): boolean {
    return (
        typeof error === "object" &&
        error !== null &&
        (error as { readonly code?: unknown }).code === EMPTY_DOCUMENT
    );
}

/** The cause when an import failed on its text, `undefined` when the editor itself failed. */
export function unreadableCauseOf(error: unknown): UnreadableCause | undefined {
    if (isEmptyDocument(error)) return "emptyDocument";
    return isUnreadableText(error) ? "unreadableText" : undefined;
}

// One reason for both: a lost edit's notice reads the same, the banner names the cause.
const LOCK_REASON: Record<UnreadableCause, EditingLockReason> = {
    unreadableText: "documentUnreadable",
    emptyDocument: "documentUnreadable",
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
    emptyDocument: {
        message:
            "This file is empty right now. The diagram is read-only until the file has a diagram again.",
        returned: "The diagram can be edited again.",
    },
};

/** Every text the banner passes to translate, for the i18n harvest. */
export const READ_ONLY_BANNER_KEYS: readonly string[] = [
    ...new Set(Object.values(BANNER_TEXTS).flatMap((texts) => [texts.message, texts.returned])),
];

/** The English source texts; the page translates them. */
export function readOnlyBannerTexts(cause: UnreadableCause): ReadOnlyBannerTexts {
    return BANNER_TEXTS[cause];
}

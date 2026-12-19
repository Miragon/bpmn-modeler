/** The DI name under which an editing surface holds its editing lock. */
export const EDITING_LOCK_SERVICE = "editingLock";

/** The eventBus event the kernel fires after the editing lock was taken or released. */
export const EDITING_LOCK_CHANGED = "surface.editingLock.changed";

/** The eventBus event the kernel fires for each edit the lock refused. */
export const EDITING_LOCK_REFUSED = "surface.editingLock.refused";

/** Why a surface refuses edits: the document's current text cannot be read. */
export type EditingLockReason = "documentUnreadable";

export interface EditingLockChangedEvent {
    readonly locked: boolean;
}

/** What a feature reads of the lock; only the kernel takes and releases it. */
export interface EditingLockService {
    isLocked(): boolean;
}

/** The code that marks an import rejection of the text itself, as opposed to a failure of the editor. */
export const UNREADABLE_TEXT = "unreadableText";

/** A rejected text; told apart by its `code`, since an `instanceof` fails across bundles. */
export interface UnreadableTextError extends Error {
    readonly code: typeof UNREADABLE_TEXT;
    readonly cause: unknown;
}

export function unreadableText(message: string, cause?: unknown): UnreadableTextError {
    return Object.assign(new Error(message), { code: UNREADABLE_TEXT, cause } as const);
}

/** Whether an import failed on the text it was given, not on the editor. */
export function isUnreadableText(error: unknown): boolean {
    return hasRejectionCode(error, UNREADABLE_TEXT);
}

/** Whether `error` is an import rejection marked with `code`. */
export function hasRejectionCode(error: unknown, code: string): boolean {
    return (
        typeof error === "object" &&
        error !== null &&
        (error as { readonly code?: unknown }).code === code
    );
}

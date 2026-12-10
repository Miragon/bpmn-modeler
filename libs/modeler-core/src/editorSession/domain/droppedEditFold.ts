import { DroppedEdit, DroppedEdits } from "./droppedEdit";

/** A fixed window from the first drop, so a notice shows within a second of the edit it reports. */
export const NOTICE_DELAY_MS = 1_000;
/**
 * An open notice covers later drops only this long: a notification left
 * unanswered in the host's notification centre must not hide new drops for good.
 */
export const NOTICE_REOPEN_AFTER_MS = 30_000;

export type DropAdmission =
    | { readonly kind: "openWindow"; readonly dueAt: number }
    | { readonly kind: "joinWindow" }
    | { readonly kind: "coveredByOpenNotice" };

export interface OpenedNotice {
    readonly noticeId: number;
    readonly drops: DroppedEdits;
}

/**
 * One editor's dropped edits, folded into as few notices as the user can
 * follow: every drop within {@link NOTICE_DELAY_MS} of the window's first
 * joins one notice, and while that notice is open, later drops show none.
 * Time is passed in; the caller owns the timer.
 */
export class DroppedEditFold {
    private window: { readonly drops: [DroppedEdit, ...DroppedEdit[]] } | undefined;
    private openNotice: { readonly noticeId: number; readonly since: number } | undefined;
    private nextNoticeId = 1;

    add(drop: DroppedEdit, now: number): DropAdmission {
        if (this.window) {
            this.window.drops.push(drop);
            return { kind: "joinWindow" };
        }
        if (this.openNotice && now - this.openNotice.since < NOTICE_REOPEN_AFTER_MS) {
            return { kind: "coveredByOpenNotice" };
        }
        this.window = { drops: [drop] };
        return { kind: "openWindow", dueAt: now + NOTICE_DELAY_MS };
    }

    /** Closes the window into a notice; `undefined` without a window. */
    open(now: number): OpenedNotice | undefined {
        if (!this.window) return undefined;
        const notice = { noticeId: this.nextNoticeId++, drops: this.window.drops };
        this.window = undefined;
        this.openNotice = { noticeId: notice.noticeId, since: now };
        return notice;
    }

    close(noticeId: number): void {
        if (this.openNotice?.noticeId === noticeId) this.openNotice = undefined;
    }

    isIdle(): boolean {
        return this.window === undefined && this.openNotice === undefined;
    }
}

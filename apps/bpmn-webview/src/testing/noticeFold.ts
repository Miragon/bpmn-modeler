/**
 * The core's `DroppedEditFold` (libs/modeler-core, editorSession/domain),
 * restated because a webview does not import the core; both answer
 * `droppedEditFold.cases.json`. Every drop within {@link NOTICE_DELAY_MS} of a
 * window's first joins one notice, and while a notice is open, for up to
 * {@link NOTICE_REOPEN_AFTER_MS}, later drops show none.
 */
export const NOTICE_DELAY_MS = 1_000;
export const NOTICE_REOPEN_AFTER_MS = 30_000;

export type NoticeAdmission =
    | { readonly kind: "openWindow"; readonly dueAt: number }
    | { readonly kind: "joinWindow" }
    | { readonly kind: "coveredByOpenNotice" };

export class NoticeFold<T> {
    private window: T[] | undefined;
    private openNotice: { readonly noticeId: number; readonly since: number } | undefined;
    private nextNoticeId = 1;

    add(item: T, now: number): NoticeAdmission {
        if (this.window) {
            this.window.push(item);
            return { kind: "joinWindow" };
        }
        if (this.openNotice && now - this.openNotice.since < NOTICE_REOPEN_AFTER_MS) {
            return { kind: "coveredByOpenNotice" };
        }
        this.window = [item];
        return { kind: "openWindow", dueAt: now + NOTICE_DELAY_MS };
    }

    open(now: number): { readonly noticeId: number; readonly items: readonly T[] } | undefined {
        if (!this.window) return undefined;
        const notice = { noticeId: this.nextNoticeId++, items: this.window };
        this.window = undefined;
        this.openNotice = { noticeId: notice.noticeId, since: now };
        return notice;
    }

    close(noticeId: number): void {
        if (this.openNotice?.noticeId === noticeId) this.openNotice = undefined;
    }
}

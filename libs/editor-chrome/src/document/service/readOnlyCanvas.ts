import {
    lockReasonOf,
    type ReadabilityChange,
    readOnlyBannerDueAt,
    readOnlyBannerTexts,
    type UnreadableCause,
} from "../domain/documentReadability";
import type { EditingLockTarget, ReadOnlyBannerView } from "../port/readOnlyCanvas";

/**
 * The page's read-only state while its document cannot be read: it locks each
 * surface it is given at once and shows the banner once it is due, after the
 * delay or at the first edit the lock refused, with the newest cause, and
 * undoes both at once with the next readable text.
 */
export class ReadOnlyCanvas {
    private cause: UnreadableCause | undefined;
    private enteredAt = 0;
    private shown = false;
    private timer: ReturnType<typeof setTimeout> | undefined;
    private target: EditingLockTarget | undefined;
    private stopListening: (() => void) | undefined;

    constructor(private banner?: ReadOnlyBannerView) {}

    get isReadOnly(): boolean {
        return this.cause !== undefined;
    }

    attachBanner(banner: ReadOnlyBannerView): void {
        this.banner = banner;
        if (this.shown) {
            this.shown = false;
            this.showBanner();
        }
    }

    /** Follows the live surface; the previous one is no longer listened to. */
    applyTo(target: EditingLockTarget | undefined): void {
        this.stopListening?.();
        this.stopListening = undefined;
        this.target = target;
        if (!target) return;
        this.stopListening = target.onRefused(() => this.editRefused());
        if (this.cause) {
            target.lock(lockReasonOf(this.cause));
        }
    }

    follow(change: ReadabilityChange): void {
        if (change.kind === "becameUnreadable") {
            this.cause = change.cause;
            this.enteredAt = Date.now();
            this.target?.lock(lockReasonOf(change.cause));
            this.scheduleBanner(readOnlyBannerDueAt(this.enteredAt));
        } else if (change.kind === "causeChanged") {
            // The lock keeps its reason: both causes lock for the same one.
            this.cause = change.cause;
            if (this.shown) this.banner?.show(readOnlyBannerTexts(change.cause));
        } else if (change.kind === "becameReadable") {
            this.cause = undefined;
            this.clearTimer();
            this.target?.unlock();
            const wasShown = this.shown;
            this.shown = false;
            this.banner?.hide(wasShown);
        }
    }

    dispose(): void {
        this.clearTimer();
        this.stopListening?.();
        this.stopListening = undefined;
    }

    private editRefused(): void {
        if (this.cause && !this.shown) {
            this.scheduleBanner(readOnlyBannerDueAt(this.enteredAt, Date.now()));
        }
    }

    private scheduleBanner(at: number): void {
        this.clearTimer();
        const wait = at - Date.now();
        if (wait <= 0) {
            this.showBanner();
            return;
        }
        this.timer = setTimeout(() => {
            this.timer = undefined;
            this.showBanner();
        }, wait);
    }

    private showBanner(): void {
        if (!this.cause || this.shown) return;
        this.shown = true;
        this.banner?.show(readOnlyBannerTexts(this.cause));
    }

    private clearTimer(): void {
        clearTimeout(this.timer);
        this.timer = undefined;
    }
}

import type { EditingLockReason } from "@miragon/bpmn-modeler-types/domain";

import type { ReadOnlyBannerTexts } from "../domain/documentReadability";

/** The live surface's editing lock, as the page reaches it; the viewer has none. */
export interface EditingLockTarget {
    lock(reason: EditingLockReason): void;
    unlock(): void;
    /** Runs on every edit the lock refuses; the returned function stops it. */
    onRefused(listener: () => void): () => void;
}

/** Where the page says why its canvas is read-only. */
export interface ReadOnlyBannerView {
    /** Shows the banner, or replaces the text of the one shown. */
    show(texts: ReadOnlyBannerTexts): void;
    /** Hides the banner; `announceReturn` tells a screen reader the canvas edits again. */
    hide(announceReturn: boolean): void;
}

import { createElement, Info } from "lucide";

import type { UndoHistoryHintView } from "../../port/undoHistoryHint";

/** Long enough to read the hint after a key that seemed to do nothing. */
export const UNDO_HISTORY_HINT_SHOWN_MS = 5000;

/**
 * The hint over the canvas, where the eyes are when an undo does nothing. The
 * status region exists, empty, from the start, since a region inserted with
 * its text is not announced reliably.
 */
export function mountUndoHistoryHint(
    host: HTMLElement,
    translate: (text: string) => string,
): UndoHistoryHintView {
    host.classList.add("undo-history-host");
    const region = document.createElement("div");
    region.className = "undo-history-hint";
    region.setAttribute("role", "status");
    region.setAttribute("aria-live", "polite");
    region.hidden = true;
    const text = document.createElement("span");
    host.appendChild(region);
    let hideTimer: ReturnType<typeof setTimeout> | undefined;

    return {
        show(message: string): void {
            clearTimeout(hideTimer);
            text.textContent = translate(message);
            region.replaceChildren(
                createElement(Info, {
                    "width": 16,
                    "height": 16,
                    "stroke-width": 2.5,
                    "aria-hidden": "true",
                    "class": "undo-history-hint-icon",
                }),
                text,
            );
            region.hidden = false;
            hideTimer = setTimeout(() => {
                region.hidden = true;
                region.replaceChildren();
            }, UNDO_HISTORY_HINT_SHOWN_MS);
        },
    };
}

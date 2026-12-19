/**
 * Focuses the canvas from a key handler and keeps it focused through the rest
 * of that keystroke: a browser's own Escape handling may blur the focused
 * element after the page's handlers ran, even when they prevented the default,
 * which drops the focus the handler has just given the canvas. Once `owner`
 * aborts, the canvas may be destroyed, so the second focus is skipped.
 */
export function focusCanvasFromKeystroke(focusCanvas: () => void, owner?: AbortSignal): void {
    focusCanvas();
    setTimeout(() => {
        if (owner?.aborted) return;
        const focusDroppedIntoNothing =
            document.activeElement === null || document.activeElement === document.body;
        if (focusDroppedIntoNothing) {
            focusCanvas();
        }
    });
}

import { type ZoomKeyPlatform, zoomKeyAction } from "@miragon/bpmn-modeler-browser";

const MODAL = '[aria-modal="true"], dialog[open]';

export interface ZoomKeyGuardOptions {
    /** The host zooms the page with the reset chord too (a browser frame), so keep it everywhere. */
    readonly resetEverywhere?: boolean;
    readonly platform?: ZoomKeyPlatform;
}

/**
 * Keeps the zoom chords from the host: VS Code and Theia forward a keydown that reaches the frame's
 * window to the workbench, which zooms the whole window. Listening on the document as the event
 * bubbles, it lets the canvas zoom first and swallows zoom in and out only after. The reset chord
 * is also the IDE's "Focus Primary Side Bar", so it is kept only where the canvas took it, unless
 * `resetEverywhere`. ⇧1 is no chord and passes, so a field still types "!". While a modal dialog is
 * open it stands aside.
 */
export function installZoomKeyGuard({
    resetEverywhere = false,
    platform,
}: ZoomKeyGuardOptions = {}): () => void {
    const swallow = (event: KeyboardEvent) => {
        const action = zoomKeyAction(event, platform);
        if (!action || action === "fit" || document.querySelector(MODAL)) return;
        if (action === "zoomReset" && !resetEverywhere && !event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
    };
    document.addEventListener("keydown", swallow);
    return () => document.removeEventListener("keydown", swallow);
}

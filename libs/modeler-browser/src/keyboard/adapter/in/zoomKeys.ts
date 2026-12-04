/** What a zoom key asks for; the canvas and the page guard read the same keys. */
export type ZoomKeyAction = "zoomIn" | "zoomOut" | "zoomReset" | "fit";

/** The platform's command modifier: ⌘ on macOS, where ⌃ chords are the IDE's own; Ctrl elsewhere. */
export type ZoomKeyPlatform = "mac" | "other";

const ZOOM_CHARACTERS: Readonly<Record<string, ZoomKeyAction>> = {
    "+": "zoomIn",
    "=": "zoomIn",
    "-": "zoomOut",
    "_": "zoomOut",
};

export function currentZoomKeyPlatform(): ZoomKeyPlatform {
    const platform =
        (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData
            ?.platform ?? navigator.platform;
    return /mac/i.test(platform) ? "mac" : "other";
}

/**
 * The zoom action a keydown asks for, or nothing: the command modifier with `+` `=` `-` `_` (with
 * ⇧ and on the numpad) and `0`, and ⇧1 for fit. The 0 and the 1 go by key position, so every
 * layout has them; ⇧0, which types "=" on a German layout, is none. Alt and an IME composition
 * never zoom.
 */
export function zoomKeyAction(
    event: KeyboardEvent,
    platform: ZoomKeyPlatform = currentZoomKeyPlatform(),
): ZoomKeyAction | undefined {
    if (event.altKey || event.isComposing) return undefined;
    const [command, otherModifier] =
        platform === "mac" ? [event.metaKey, event.ctrlKey] : [event.ctrlKey, event.metaKey];
    if (otherModifier) return undefined;
    return command ? commandZoomAction(event) : fitAction(event);
}

function commandZoomAction(event: KeyboardEvent): ZoomKeyAction | undefined {
    if (event.code === "Digit0") return event.shiftKey ? undefined : "zoomReset";
    // With NumLock off the numpad 0 is Insert.
    if (event.code === "Numpad0") return event.key === "0" ? "zoomReset" : undefined;
    return ZOOM_CHARACTERS[event.key];
}

function fitAction(event: KeyboardEvent): ZoomKeyAction | undefined {
    return event.shiftKey && event.code === "Digit1" ? "fit" : undefined;
}

/** A host whose window never passes the zoom keys to the page marks an ancestor of the canvas `off`. */
export const ZOOM_KEY_HINTS_ATTRIBUTE = "data-zoom-key-hints";

/** Whether the host keeps the zoom keys, so the island names none. */
export function hostKeepsZoomKeys(canvasContainer: Element): boolean {
    return canvasContainer.closest(`[${ZOOM_KEY_HINTS_ATTRIBUTE}="off"]`) !== null;
}

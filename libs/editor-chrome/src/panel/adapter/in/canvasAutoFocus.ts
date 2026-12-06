import {
    LOADING_STARTUP_FOCUS,
    type StartupFocusEffect,
    type StartupFocusEvent,
    startupFocusAfter,
} from "../../domain/startupFocus";

export interface CanvasAutoFocusOptions {
    focusCanvas: () => void;
    schedule?: (callback: () => void) => void;
}

function isNothingFocused(): boolean {
    const activeElement = document.activeElement;
    return activeElement === null || activeElement === document.body;
}

// diagram-js only receives shortcuts on the canvas SVG, but a re-created webview starts with
// focus on <body>. Never steal focus from an element the user (or a restore) already focused.
export function installCanvasAutoFocus(options: CanvasAutoFocusOptions): () => void {
    const schedule = options.schedule ?? requestAnimationFrame;

    // Deferred so a click that focuses the window lands its own focus first.
    const scheduleFocusIfNothingFocused = (): void =>
        schedule(() => {
            if (isNothingFocused()) {
                options.focusCanvas();
            }
        });

    window.addEventListener("focus", scheduleFocusIfNothingFocused);

    // The host may have focused the window before this listener existed.
    if (document.hasFocus()) {
        scheduleFocusIfNothingFocused();
    }

    return () => window.removeEventListener("focus", scheduleFocusIfNothingFocused);
}

// Programmatic focus inside the frame also moves the host's focus into it, which is what the
// window "focus" path cannot do when the host's own focus attempt never reached the frame.
function takeFocus(focusWhenNothingFocused: () => void): void {
    const activeElement = document.activeElement;
    if (isNothingFocused()) {
        focusWhenNothingFocused();
    } else if (activeElement instanceof HTMLElement || activeElement instanceof SVGElement) {
        activeElement.focus();
    }
}

// The body stays the active element, so the checks above still see nothing focused.
function focusBody(): void {
    document.body.tabIndex = -1;
    document.body.focus({ preventScroll: true });
}

export interface StartupCanvasFocus {
    /** The host's answer to the page's focus request, which may come before the canvas exists. */
    hostAskedForFocus(): void;
    canvasReady(): void;
    dispose(): void;
}

export function createStartupCanvasFocus(focusCanvas: () => void): StartupCanvasFocus {
    let state = LOADING_STARTUP_FOCUS;

    function apply(event: StartupFocusEvent): void {
        const transition = startupFocusAfter(state, event);
        state = transition.state;
        transition.effects.forEach(runEffect);
    }

    function runEffect(effect: StartupFocusEffect): void {
        switch (effect) {
            case "holdFocusOnPage":
                takeFocus(focusBody);
                break;
            case "releasePage":
                document.body.removeAttribute("tabindex");
                break;
            case "focusCanvas":
                takeFocus(focusCanvas);
                break;
        }
    }

    const pageFocused = (): void => apply({ kind: "pageFocused" });
    window.addEventListener("focus", pageFocused);
    const stopWatchingPageFocus = (): void => window.removeEventListener("focus", pageFocused);

    return {
        hostAskedForFocus() {
            apply({ kind: "hostAskedForFocus" });
            if (document.hasFocus()) {
                pageFocused();
            }
        },
        canvasReady() {
            apply({ kind: "canvasReady", pageHasFocus: document.hasFocus() });
            stopWatchingPageFocus();
        },
        dispose: stopWatchingPageFocus,
    };
}

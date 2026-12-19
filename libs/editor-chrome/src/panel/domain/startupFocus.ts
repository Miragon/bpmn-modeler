/**
 * The host's answer to the page's focus request can arrive before the canvas exists.
 * The page then holds the focus itself until the canvas is ready.
 */
export type StartupFocus =
    | { readonly stage: "loading"; readonly hostAsked: false }
    | { readonly stage: "loading"; readonly hostAsked: true; readonly pageHeldFocus: boolean }
    | { readonly stage: "ready" };

export type StartupFocusEvent =
    | { readonly kind: "hostAskedForFocus" }
    | { readonly kind: "pageFocused" }
    | { readonly kind: "canvasReady"; readonly pageHasFocus: boolean };

export type StartupFocusEffect =
    /** Move the host's focus into the page, keeping a control the user already focused. */
    | "holdFocusOnPage"
    /** Undo what holding the focus changed on the page. */
    | "releasePage"
    | "focusCanvas";

export interface StartupFocusTransition {
    readonly state: StartupFocus;
    readonly effects: readonly StartupFocusEffect[];
}

export const LOADING_STARTUP_FOCUS: StartupFocus = { stage: "loading", hostAsked: false };

const READY: StartupFocus = { stage: "ready" };

export function startupFocusAfter(
    state: StartupFocus,
    event: StartupFocusEvent,
): StartupFocusTransition {
    if (state.stage === "ready") {
        return { state, effects: event.kind === "hostAskedForFocus" ? ["focusCanvas"] : [] };
    }
    switch (event.kind) {
        case "hostAskedForFocus":
            return {
                state: { stage: "loading", hostAsked: true, pageHeldFocus: false },
                effects: ["holdFocusOnPage"],
            };
        case "pageFocused":
            return {
                state: state.hostAsked ? { ...state, pageHeldFocus: true } : state,
                effects: [],
            };
        case "canvasReady":
            return { state: READY, effects: effectsOnCanvasReady(state, event.pageHasFocus) };
    }
}

// Neither host sees a palette or menu opened while the page loads; only the page sees its
// focus leave. A page the focus never reached cannot tell, so it focuses the canvas as before.
function effectsOnCanvasReady(
    state: Exclude<StartupFocus, { stage: "ready" }>,
    pageHasFocus: boolean,
): readonly StartupFocusEffect[] {
    if (!state.hostAsked) {
        return [];
    }
    const userMovedOn = state.pageHeldFocus && !pageHasFocus;
    return userMovedOn ? ["releasePage"] : ["releasePage", "focusCanvas"];
}

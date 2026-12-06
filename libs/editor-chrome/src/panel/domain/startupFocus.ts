export type StartupFocus =
    | { readonly stage: "loading"; readonly hostAsked: false }
    | { readonly stage: "loading"; readonly hostAsked: true; readonly pageHeldFocus: boolean }
    | { readonly stage: "ready" };

export type StartupFocusEvent =
    | { readonly kind: "hostAskedForFocus" }
    | { readonly kind: "pageFocused" }
    | { readonly kind: "canvasReady"; readonly pageHasFocus: boolean };

export type StartupFocusEffect = "holdFocusOnPage" | "releasePage" | "focusCanvas";

export interface StartupFocusTransition {
    readonly state: StartupFocus;
    readonly effects: readonly StartupFocusEffect[];
}

export const LOADING_STARTUP_FOCUS: StartupFocus = { stage: "loading", hostAsked: false };

export function startupFocusAfter(
    state: StartupFocus,
    _event: StartupFocusEvent,
): StartupFocusTransition {
    return { state, effects: [] };
}

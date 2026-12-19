/** The error a kept surface without the plugins is reported with. */
interface PluginBlame {
    readonly error: unknown;
}

/**
 * One try at a surface: with the plugins or without, and whether the diagram
 * is opened in it before it is kept, so a plugin that breaks the first import
 * is caught as well as one that breaks the construction.
 */
export interface OpeningAttempt {
    readonly withPlugins: boolean;
    readonly probe: boolean;
    readonly blame?: PluginBlame;
}

export type AttemptResult =
    | { readonly kind: "opened" }
    | { readonly kind: "buildFailed"; readonly error: unknown }
    | { readonly kind: "openFailed"; readonly error: unknown };

export type OpeningStep =
    | { readonly kind: "keep"; readonly blame?: PluginBlame }
    | { readonly kind: "retry"; readonly attempt: OpeningAttempt }
    | { readonly kind: "fail"; readonly error: unknown };

export function firstAttempt(probe: boolean): OpeningAttempt {
    return { withPlugins: true, probe };
}

/**
 * What follows an attempt. The plugins are blamed only once a surface without
 * them opened; a diagram that fails without them too is the document's fault,
 * so the plugins are kept. Every path ends within four builds.
 */
export function nextStep(attempt: OpeningAttempt, result: AttemptResult): OpeningStep {
    if (result.kind === "opened") {
        return attempt.blame ? { kind: "keep", blame: attempt.blame } : { kind: "keep" };
    }
    if (attempt.withPlugins) {
        return {
            kind: "retry",
            attempt: {
                withPlugins: false,
                // A construction failure is the plugins' whatever the diagram holds.
                probe: result.kind === "openFailed",
                blame: { error: result.error },
            },
        };
    }
    return result.kind === "buildFailed"
        ? { kind: "fail", error: result.error }
        : { kind: "retry", attempt: { withPlugins: true, probe: false } };
}

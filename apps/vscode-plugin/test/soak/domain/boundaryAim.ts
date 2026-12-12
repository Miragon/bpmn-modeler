// The same-element band: the peer's rename fired at a delay from our Enter,
// so its change and ours reach VS Code within its refusal window. On the
// same element the losing change never lands, so no offset can be measured
// (unlike raceAim); a staircase on which change landed first finds the band.

import type { NameWinner } from "./sameElement";

const MIN_STEP_MS = 1;
export const MAX_STEP_MS = 16;

/** The peer's fire delay after our Enter; negative: before it. */
export interface BoundaryAim {
    readonly delayMs: number;
    readonly stepMs: number;
    readonly lastMove: "later" | "earlier" | null;
    /** The next nudge on a hit, so hits sample the band rather than one point. */
    readonly jitterMs: 1 | -1;
}

/** `bandHit`: a refusal in the try; `unknown`: the try tells nothing, as a harness error. */
export type LandingClass = "peerLandedFirst" | "oursLandedFirst" | "bandHit" | "unknown";

export const INITIAL_BOUNDARY_AIM: BoundaryAim = {
    delayMs: 0,
    stepMs: 4,
    lastMove: null,
    jitterMs: 1,
};

function stepAfter(aim: BoundaryAim, move: "later" | "earlier"): number {
    if (aim.lastMove === null) return aim.stepMs;
    return aim.lastMove === move
        ? Math.min(MAX_STEP_MS, aim.stepMs * 2)
        : Math.max(MIN_STEP_MS, aim.stepMs / 2);
}

/** A miss moves toward the other order: a peer that landed first fires later next time. */
export function boundaryAimAfter(aim: BoundaryAim, landing: LandingClass): BoundaryAim {
    if (landing === "unknown") return aim;
    if (landing === "bandHit") {
        return {
            ...aim,
            delayMs: aim.delayMs + aim.jitterMs,
            jitterMs: aim.jitterMs === 1 ? -1 : 1,
        };
    }
    const move = landing === "peerLandedFirst" ? "later" : "earlier";
    const stepMs = stepAfter(aim, move);
    return {
        ...aim,
        delayMs: aim.delayMs + (move === "later" ? stepMs : -stepMs),
        stepMs,
        lastMove: move,
    };
}

/** Any refusal is a hit; else the name that reached the document first tells the order. */
export function landingClassOf({
    refusals,
    documentNames,
}: {
    readonly refusals: number;
    readonly documentNames: readonly NameWinner[];
}): LandingClass {
    if (refusals > 0) return "bandHit";
    const first = documentNames.find(
        (name) => name === "ours" || name === "peers" || name === "mixed",
    );
    if (first === "peers") return "peerLandedFirst";
    return first === "ours" ? "oursLandedFirst" : "unknown";
}

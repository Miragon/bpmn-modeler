/** How the viewer names the plane a pane opens with, whatever its process is called. */
export const OPENING_PLANE = "";

/** Which plane a BPMN diff pane shows, and whether it shows the one it shares with its partner. */
export interface DiffPanePlane {
    /** The plane shown, as far as the pane saw it change; the viewer reports only the user's. */
    readonly shown: string;
    /** The plane both panes are to show: the one the partner or this pane entered last. */
    readonly wanted: string;
    /** This version lacks {@link wanted}; one plane's coordinates mean nothing on another, so no viewport is synced. */
    readonly missing: boolean;
}

export type DiffPanePlaneEvent =
    /** The pane entered a plane itself, or the user did on it. */
    | { readonly kind: "shown"; readonly planeId: string }
    /** The pane tried to enter the partner's plane. */
    | { readonly kind: "entered"; readonly planeId: string; readonly found: boolean }
    /** A step or Show all brought the panes together on the plane shown. */
    | { readonly kind: "together" }
    /** A changed file was imported, which opens the opening plane. */
    | { readonly kind: "imported" };

export interface DiffPanePlaneTransition {
    readonly plane: DiffPanePlane;
    /** The plane the pane tries to enter next, reporting it as `entered`. */
    readonly planeToEnter?: string;
}

export const INITIAL_DIFF_PANE_PLANE: DiffPanePlane = {
    shown: OPENING_PLANE,
    wanted: OPENING_PLANE,
    missing: false,
};

export function nextDiffPanePlane(
    plane: DiffPanePlane,
    event: DiffPanePlaneEvent,
): DiffPanePlaneTransition {
    switch (event.kind) {
        case "shown":
            return { plane: { shown: event.planeId, wanted: event.planeId, missing: false } };
        case "entered":
            return {
                plane: {
                    shown: event.found ? event.planeId : plane.shown,
                    wanted: event.planeId,
                    missing: !event.found,
                },
            };
        case "together":
            return { plane: { ...plane, wanted: plane.shown, missing: false } };
        case "imported":
            return {
                plane: { shown: OPENING_PLANE, wanted: plane.wanted, missing: false },
                planeToEnter: plane.wanted === OPENING_PLANE ? undefined : plane.wanted,
            };
    }
}

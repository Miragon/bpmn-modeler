import {
    isModeAvailable,
    type DetectedEngine,
    type SurfaceMode,
    type Translate,
} from "@miragon/bpmn-modeler-types";

/** Human-readable label for each mode, in the mode switch's tabs and the deprecated strip. */
export const MODE_LABEL: Record<SurfaceMode, string> = {
    view: "View",
    design: "Design",
    implement: "Implement",
};

/** One-line explanation of each mode. */
export const MODE_DESCRIPTION: Record<SurfaceMode, string> = {
    view: "Read-only",
    design: "Engine-neutral modeling",
    implement: "Camunda properties, templates and lint",
};

/** Why Implement is unavailable when the model carries no execution platform. */
export const IMPLEMENT_UNAVAILABLE_HINT =
    "Implement needs a Camunda execution platform — this model has none. Assign one to enable it.";

export interface ModeSwitchState {
    mode: SurfaceMode;
    engine: DetectedEngine;
    busy: boolean;
}

/** Writes the live mode and whether a switch is running onto the element that holds the switch. */
export function stampModeHost(host: HTMLElement | undefined, state: ModeSwitchState): void {
    host?.setAttribute("data-surface-mode", state.mode);
    host?.setAttribute("aria-busy", state.busy ? "true" : "false");
}

/** The translated label of `mode`, and the reason it cannot be chosen when `engine` rules it out. */
export function modeEntry(
    t: Translate,
    mode: SurfaceMode,
    engine: DetectedEngine,
): { label: string; description: string; unavailableReason?: string } {
    return {
        label: t(MODE_LABEL[mode]),
        description: t(MODE_DESCRIPTION[mode]),
        unavailableReason: isModeAvailable(mode, engine)
            ? undefined
            : t(IMPLEMENT_UNAVAILABLE_HINT),
    };
}

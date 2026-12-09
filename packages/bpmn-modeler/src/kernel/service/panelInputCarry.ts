import type { DroppedInput } from "@miragon/bpmn-modeler-types";

import type { ImportCarryParticipant } from "./importCarry";

interface PendingPanelInput {
    cancelPendingInput(): readonly DroppedInput[];
}

/**
 * Drops the properties-panel input still waiting in its debounce: it was typed
 * against the revision the import replaces, so applying it would edit removed elements.
 */
export function panelInputParticipant(pendingInput: PendingPanelInput): ImportCarryParticipant {
    return {
        capture: () =>
            pendingInput.cancelPendingInput().map(({ origin, text }) => ({
                kind: "panelInput",
                elementId: origin?.elementId,
                field: origin?.fieldId,
                text,
            })),
    };
}

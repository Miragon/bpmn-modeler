import type { DroppedInput } from "@miragon/bpmn-modeler-types";

import type { ImportCarryParticipant } from "./importCarry";

interface CancellablePanelInput {
    cancel(): readonly DroppedInput[];
}

/**
 * Drops the properties-panel input still waiting in its debounce: it was typed
 * against the revision the import replaces, so applying it would edit removed elements.
 */
export function panelInputParticipant(pendingInput: CancellablePanelInput): ImportCarryParticipant {
    return {
        capture: () => ({
            losses: pendingInput.cancel().map(({ origin, text }) => ({
                kind: "panelInput",
                elementId: origin?.elementId,
                field: origin?.fieldId,
                text,
            })),
        }),
    };
}

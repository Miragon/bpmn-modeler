import type { DroppedInput } from "@miragon/bpmn-modeler-types";

import { type ImportOutcome, restoresInputAfter } from "../domain/importOutcome";
import type { LocalInputLoss } from "../domain/localInputLoss";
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
        capture: () => {
            const dropped = pendingInput.cancel();
            if (dropped.length === 0) {
                return {};
            }
            return {
                resume: (outcome: ImportOutcome): readonly LocalInputLoss[] => {
                    const reason = restoresInputAfter(outcome) ? "reimported" : "failed";
                    return dropped.map(({ origin, text }) => ({
                        kind: "panelInput",
                        elementId: origin?.elementId,
                        field: origin?.fieldId,
                        text,
                        reason,
                    }));
                },
            };
        },
    };
}

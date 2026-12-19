import {
    HOLDS_NOTHING,
    HOLDS_UNKNOWN,
    type HeldElements,
    holdsElements,
} from "../domain/heldInputAcrossPatch";
import { type ImportOutcome, restoresInputAfter } from "../domain/importOutcome";
import type { LocalInputLoss } from "../domain/localInputLoss";
import {
    type DroppedPanelCall,
    droppedPanelCallLoss,
    type HeldPanelField,
    heldPanelField,
    panelInputAcrossImport,
    type ReimportedPanelField,
} from "../domain/panelInputAcrossImport";
import type { CapturedInput, ImportCarryParticipant } from "./importCarry";
import { PanelInputRestore } from "./panelInputRestore";
import type { PendingPanelInput } from "./pendingPanelInput";
import type { LiveServices } from "./surfaceCore";

interface ElementRegistry {
    get(id: string): unknown;
}

function heldInputLoss(
    held: HeldPanelField | undefined,
    reimported: ReimportedPanelField,
): LocalInputLoss[] {
    const decision = held?.input && panelInputAcrossImport(held.input, reimported);
    return decision?.kind === "drop" && decision.loss ? [decision.loss] : [];
}

/**
 * Properties-panel input still waiting in its debounce when an import clears the
 * diagram: it was typed against the revision the import replaces, so it is dropped
 * before the import. After a re-import the focused field's input goes back into the
 * same field of the element with the same id, unless the peer changed that field.
 */
export class PanelInputCarry implements ImportCarryParticipant {
    private waiting: PanelInputRestore | undefined;

    constructor(
        private readonly pending: PendingPanelInput,
        private readonly services: LiveServices,
    ) {}

    /**
     * The element of the field input waits for: the panel re-renders a patched
     * element, which would apply or lose it. Input on its way back into a field,
     * or waiting for one that lost the focus, may be on any element.
     */
    heldElements(): HeldElements {
        if (!this.pending.hasPending()) {
            return HOLDS_NOTHING;
        }
        const elementId = this.pending.hasWaitingInput()
            ? this.pending.restore()?.focusedField()?.elementId
            : undefined;
        return elementId === undefined ? HOLDS_UNKNOWN : holdsElements([elementId]);
    }

    capture(): CapturedInput {
        const focused = this.pending.restore()?.focusedField();
        const dropped = this.pending.cancel();
        // A newer import takes over a restore that still waits, so only one ever writes.
        const earlier = this.waiting?.takeOver();
        this.waiting = undefined;
        const { held, superseded, others } = heldPanelField(focused, dropped, earlier);
        if (!held && others.length === 0) {
            return {};
        }
        return {
            resume: (outcome) => this.resume(outcome, held, others, superseded),
        };
    }

    private resume(
        outcome: ImportOutcome,
        held: HeldPanelField | undefined,
        others: readonly DroppedPanelCall[],
        superseded: HeldPanelField | undefined,
    ): readonly LocalInputLoss[] | Promise<readonly LocalInputLoss[]> {
        const restores = restoresInputAfter(outcome);
        const losses = [
            ...others.map((call) => droppedPanelCallLoss(call, outcome)),
            ...heldInputLoss(superseded, { kind: restores ? "unreadable" : "failed" }),
        ];
        if (!held || !this.pending.restore()) {
            return [...losses, ...heldInputLoss(held, { kind: "unreadable" })];
        }
        if (!restores) {
            return [...losses, ...heldInputLoss(held, { kind: "failed" })];
        }
        if (!this.services.liveService<ElementRegistry>("elementRegistry")?.get(held.elementId)) {
            return [...losses, ...heldInputLoss(held, { kind: "gone" })];
        }
        const restore = new PanelInputRestore(held, this.pending, this.services);
        this.waiting = restore;
        return restore.start().then((later) => [...losses, ...later]);
    }
}

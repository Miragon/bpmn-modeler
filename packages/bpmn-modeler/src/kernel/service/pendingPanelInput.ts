import type { DroppedInput, InputFieldRestore } from "@miragon/bpmn-modeler-types";

import { DEBOUNCE_INPUT } from "../domain/kernelNames";
import type { FlushableDebounceInput } from "../port/kernelServices";
import type { LiveServices } from "./surfaceCore";

type PanelInputSlot = Omit<FlushableDebounceInput, "cancel"> &
    Partial<Pick<FlushableDebounceInput, "cancel">>;

/** Input on its way back into a field after a re-import, which a flush must not skip. */
export interface WaitingPanelInput {
    /** Puts the input back now, where it can, so the flush applies it. */
    finishNow(): void;
}

// Keyed by the interface, so a member added to it fails compilation here.
const RESTORE_MEMBERS = Object.keys({
    focusedField: true,
    readField: true,
    openPopup: true,
    writeField: true,
} satisfies Record<keyof InputFieldRestore, true>) as (keyof InputFieldRestore)[];

/**
 * The properties-panel input still waiting in the `debounceInput` slot, or on its
 * way back into its field after a re-import.
 */
export class PendingPanelInput {
    private restoring: WaitingPanelInput | undefined;

    constructor(private readonly services: LiveServices) {}

    /** `false` once destroyed: a torn-down panel holds no input. */
    hasPending(): boolean {
        const slot = this.slot();
        return !!slot && (this.restoring !== undefined || slot.hasPending());
    }

    /** Whether input waits in the slot's debounce; input on its way back does not count. */
    hasWaitingInput(): boolean {
        return this.slot()?.hasPending() ?? false;
    }

    /** A no-op once destroyed. */
    flush(): void {
        const slot = this.slot();
        if (slot) {
            try {
                this.restoring?.finishNow();
            } finally {
                slot.flush();
            }
        }
    }

    /** Drops the waiting input; nothing once destroyed or when the slot cannot cancel. */
    cancel(): readonly DroppedInput[] {
        const input = this.slot();
        return typeof input?.cancel === "function" ? input.cancel() : [];
    }

    /** How the slot puts dropped input back; none when it lacks a member or is destroyed. */
    restore(): InputFieldRestore | undefined {
        const slot = this.slot();
        return slot && RESTORE_MEMBERS.every((member) => typeof slot[member] === "function")
            ? (slot as InputFieldRestore)
            : undefined;
    }

    /** Counts `input` as pending until {@link release} ends it. */
    holdBack(input: WaitingPanelInput): void {
        this.restoring = input;
    }

    release(input: WaitingPanelInput): void {
        if (this.restoring === input) {
            this.restoring = undefined;
        }
    }

    // The stock properties panel fills the slot with a plain debounce function,
    // and a slot written before `cancel` joined the contract has none.
    private slot(): PanelInputSlot | undefined {
        const input = this.services.liveService<Partial<FlushableDebounceInput>>(DEBOUNCE_INPUT);
        return typeof input?.hasPending === "function" && typeof input.flush === "function"
            ? (input as PanelInputSlot)
            : undefined;
    }
}

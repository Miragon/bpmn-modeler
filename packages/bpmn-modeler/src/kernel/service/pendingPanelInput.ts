import type { DroppedInput } from "@miragon/bpmn-modeler-types";

import { DEBOUNCE_INPUT } from "../domain/kernelNames";
import type { FlushableDebounceInput } from "../port/kernelServices";

/** The services of the live bpmn-js instance; `undefined` once it is destroyed. */
export interface LiveServices {
    liveService<S>(name: string): S | undefined;
}

type PanelInputSlot = Omit<FlushableDebounceInput, "cancel"> &
    Partial<Pick<FlushableDebounceInput, "cancel">>;

/** The properties-panel input still waiting in the `debounceInput` slot. */
export class PendingPanelInput {
    constructor(private readonly services: LiveServices) {}

    /** `false` once destroyed: a torn-down panel holds no input. */
    hasPending(): boolean {
        return this.slot()?.hasPending() ?? false;
    }

    /** A no-op once destroyed. */
    flush(): void {
        this.slot()?.flush();
    }

    /** Drops the waiting input; nothing once destroyed or when the slot cannot cancel. */
    cancel(): readonly DroppedInput[] {
        const input = this.slot();
        return typeof input?.cancel === "function" ? input.cancel() : [];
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

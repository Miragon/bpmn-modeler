import type { InputFieldReading } from "@miragon/bpmn-modeler-types";

import type { LocalInputLoss } from "../domain/localInputLoss";
import {
    type HeldPanelField,
    panelFocusAcrossImport,
    panelInputAcrossImport,
    type ReimportedPanelField,
} from "../domain/panelInputAcrossImport";
import type { TextRange } from "../domain/textRange";
import type { PendingPanelInput, WaitingPanelInput } from "./pendingPanelInput";
import type { LiveServices } from "./surfaceCore";

interface DirectEditing {
    isActive(): boolean;
}

/** How often the panel is looked at for the redrawn field. */
export const FIELD_POLL_MS = 16;
// Counted, not timed: a hidden page's throttled timers stretch the wait instead of cutting it short.
export const FIELD_POLL_TICKS = 60;

const NO_LOSS: readonly LocalInputLoss[] = [];

// A hidden field still opens; only a flush or the wait's end takes it as it is.
function isStillDrawing(reading: InputFieldReading | undefined): boolean {
    return reading?.kind === "waiting" || reading?.kind === "hidden";
}

function reimportedField(reading: InputFieldReading): ReimportedPanelField {
    switch (reading.kind) {
        case "found":
        case "hidden":
            return { kind: "found", text: reading.text };
        case "absent":
            return { kind: "fieldGone" };
        case "moved":
        case "waiting":
            return { kind: "unreadable" };
    }
}

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Puts a held panel field back once the panel drew it again after a re-import:
 * the panel redraws after the import, and a FEEL field's editor later still.
 */
export class PanelInputRestore implements WaitingPanelInput {
    readonly done: Promise<readonly LocalInputLoss[]>;

    private resolveDone: (losses: readonly LocalInputLoss[]) => void = () => {};

    private rejectDone: (error: unknown) => void = () => {};

    private readonly abort = new AbortController();

    private settled = false;

    constructor(
        private readonly held: HeldPanelField,
        private readonly pending: PendingPanelInput,
        private readonly services: LiveServices,
    ) {
        this.done = new Promise((resolve, reject) => {
            this.resolveDone = resolve;
            this.rejectDone = reject;
        });
    }

    /**
     * Starts the wait; a flush meanwhile puts the input back at once. A slot that
     * throws rejects the promise, so it is reported and no longer counts as pending.
     */
    start(): Promise<readonly LocalInputLoss[]> {
        this.pending.holdBack(this);
        this.waitForField().catch((error: unknown) => this.fail(error));
        return this.done;
    }

    finishNow(): void {
        if (!this.settled) {
            this.abort.abort();
            try {
                this.finishWith(this.read(), true);
            } catch (error) {
                this.fail(error);
            }
        }
    }

    /** Ends the wait unwritten and unreported; the held field goes to a newer import's capture. */
    takeOver(): HeldPanelField | undefined {
        if (this.settled) {
            return undefined;
        }
        this.abort.abort();
        this.settle(NO_LOSS);
        return this.held;
    }

    private async waitForField(): Promise<void> {
        for (let tick = 0; tick < FIELD_POLL_TICKS; tick++) {
            const reading = this.read();
            if (!isStillDrawing(reading)) {
                this.finishWith(reading, false);
                return;
            }
            await delay(FIELD_POLL_MS);
            if (this.abort.signal.aborted) {
                return;
            }
        }
        this.finishWith(this.read(), false);
    }

    // `undefined` once the surface is destroyed.
    private read(): InputFieldReading | undefined {
        const restore = this.pending.restore();
        if (!restore) {
            return undefined;
        }
        // New input in the debounce or an open label editor: the user moved on.
        const directEditing = this.services.liveService<DirectEditing>("directEditing");
        if (this.pending.hasWaitingInput() || directEditing?.isActive()) {
            return { kind: "moved" };
        }
        return restore.readField({ elementId: this.held.elementId, fieldId: this.held.field });
    }

    private finishWith(reading: InputFieldReading | undefined, now: boolean): void {
        if (!reading) {
            this.settle(NO_LOSS);
            return;
        }
        const reimported = reimportedField(reading);
        const { input } = this.held;
        if (!input) {
            const focus = panelFocusAcrossImport(this.held.selection, reimported);
            if (focus.kind === "focus") {
                this.putBack(undefined, focus.selection, now);
            } else {
                this.settle(NO_LOSS);
            }
            return;
        }
        const decision = panelInputAcrossImport(input, reimported);
        if (decision.kind === "drop") {
            this.settle(decision.loss ? [decision.loss] : NO_LOSS);
            return;
        }
        this.putBack(decision.text, decision.selection, now);
    }

    // A flush cannot wait for the pop-up, so it writes into the field.
    private putBack(text: string | undefined, selection: TextRange, now: boolean): void {
        if (this.held.inPopup && !now) {
            this.putBackIntoPopup(text, selection).catch((error: unknown) => this.fail(error));
        } else {
            this.write(text, selection, false);
        }
    }

    private async putBackIntoPopup(text: string | undefined, selection: TextRange): Promise<void> {
        const target = { elementId: this.held.elementId, fieldId: this.held.field };
        const opened =
            (await this.pending.restore()?.openPopup(target, this.abort.signal)) ?? false;
        if (!this.abort.signal.aborted) {
            this.write(text, selection, opened);
        }
    }

    private write(text: string | undefined, selection: TextRange, inPopup: boolean): void {
        const target = { elementId: this.held.elementId, fieldId: this.held.field };
        const written =
            this.pending.restore()?.writeField(target, { text, selection, inPopup }) ?? false;
        const { input } = this.held;
        const lost =
            written || text === undefined || !input
                ? undefined
                : panelInputAcrossImport(input, { kind: "unreadable" });
        this.settle(lost?.kind === "drop" && lost.loss ? [lost.loss] : NO_LOSS);
    }

    private settle(losses: readonly LocalInputLoss[]): void {
        if (this.end()) {
            this.resolveDone(losses);
        }
    }

    private fail(error: unknown): void {
        this.abort.abort();
        if (this.end()) {
            this.rejectDone(error);
        }
    }

    private end(): boolean {
        if (this.settled) {
            return false;
        }
        this.settled = true;
        this.pending.release(this);
        return true;
    }
}

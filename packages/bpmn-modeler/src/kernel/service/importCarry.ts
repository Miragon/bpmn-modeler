import type { DisposableStore } from "@miragon/bpmn-modeler-types";

import { type LocalInputLoss, localInputLossWarning } from "../domain/localInputLoss";
import type { SurfaceReporter } from "./reporting";

/** One kind of input the user can hold while an import of an outside change starts. */
export interface ImportCarryParticipant {
    /** Takes the input out of the editor before the import clears it; returns what is lost. */
    capture(): readonly LocalInputLoss[];
}

interface ClearEventBus {
    on(event: "diagram.clear", priority: number, listener: () => void): void;
    off(event: "diagram.clear", listener: () => void): void;
}

// Above every diagram-js listener (Selection's reset at 1000, Canvas#_clear at 500):
// the selection reset re-renders the panel, and its unmount flushes pending input.
const CAPTURE_PRIORITY = 2000;

/**
 * The one point where the kernel takes the user's input out of the editor before
 * an import clears it. `diagram.clear` covers every import, a direct `importXML`
 * included, and is the last synchronous point before the importer draws.
 */
export class ImportCarry {
    constructor(
        private readonly participants: readonly ImportCarryParticipant[],
        private readonly reporter: SurfaceReporter,
    ) {}

    /** Captures on every clear of `eventBus` until `store` is disposed. */
    listen(store: DisposableStore, eventBus: ClearEventBus): void {
        const capture = (): void => this.captureAll();
        eventBus.on("diagram.clear", CAPTURE_PRIORITY, capture);
        store.add(() => eventBus.off("diagram.clear", capture));
    }

    private captureAll(): void {
        for (const participant of this.participants) {
            // A throw here would abort BaseViewer#clear and with it the import.
            try {
                for (const loss of participant.capture()) {
                    this.reporter.warn(localInputLossWarning(loss));
                }
            } catch (error) {
                this.reporter.reportError(error);
            }
        }
    }
}

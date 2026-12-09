import type { DisposableStore } from "@miragon/bpmn-modeler-types";

import type { ImportOutcome } from "../domain/importOutcome";
import { type LocalInputLoss, localInputLossWarning } from "../domain/localInputLoss";
import type { SurfaceReporter } from "./reporting";

/** What a participant took out of the editor before an import cleared it. */
export interface CapturedInput {
    /**
     * Puts the input back once the re-import and its view restore are done;
     * returns what it could not put back, or a promise of it when the input goes
     * back later. An import that replaces the document never calls it, so what it
     * returns is reported only for a re-import.
     */
    resume?(outcome: ImportOutcome): ResumedInput;
}

/** The input a resume could not put back. */
type ResumedInput = readonly LocalInputLoss[] | Promise<readonly LocalInputLoss[]>;

/** One kind of input the user can hold while an import of an outside change starts. */
export interface ImportCarryParticipant {
    /** Takes the input out of the editor before the import clears it. */
    capture(): CapturedInput;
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
 * an import clears it, and puts it back after a re-import. `diagram.clear` covers
 * every import, a direct `importXML` included, and is the last synchronous point
 * before the importer draws.
 */
export class ImportCarry {
    // The resumes of the import in flight, in the participants' order.
    private carried: ((outcome: ImportOutcome) => ResumedInput)[] = [];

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

    /** Runs a re-import of the same document and resumes what its clear captured, once. */
    async carryAcross<R>(reimport: () => Promise<R>): Promise<R> {
        this.carried = [];
        let outcome: ImportOutcome = "failed";
        try {
            const result = await reimport();
            outcome = "imported";
            return result;
        } finally {
            this.resumeAll(outcome);
        }
    }

    /** Runs an import that replaces the document and drops what its clear captured. */
    async discardAcross<R>(reimport: () => Promise<R>): Promise<R> {
        try {
            return await reimport();
        } finally {
            this.carried = [];
        }
    }

    private captureAll(): void {
        this.carried = [];
        for (const participant of this.participants) {
            // A throw here would abort BaseViewer#clear and with it the import.
            try {
                const captured = participant.capture();
                if (captured.resume) {
                    this.carried.push(captured.resume.bind(captured));
                }
            } catch (error) {
                this.reporter.reportError(error);
            }
        }
    }

    private resumeAll(outcome: ImportOutcome): void {
        const resumes = this.carried;
        this.carried = [];
        for (const resume of resumes) {
            try {
                const losses = resume(outcome);
                // Not awaited: the later participants and the caller go on meanwhile.
                if (losses instanceof Promise) {
                    losses.then(
                        (later) => this.report(later),
                        (error: unknown) => this.reporter.reportError(error),
                    );
                } else {
                    this.report(losses);
                }
            } catch (error) {
                this.reporter.reportError(error);
            }
        }
    }

    private report(losses: readonly LocalInputLoss[]): void {
        for (const loss of losses) {
            this.reporter.warn(localInputLossWarning(loss));
        }
    }
}

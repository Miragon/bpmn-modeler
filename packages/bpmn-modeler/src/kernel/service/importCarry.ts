import type { DisposableStore } from "@miragon/bpmn-modeler-types";

import { HOLDS_NOTHING, HOLDS_UNKNOWN, type HeldElements } from "../domain/heldInputAcrossPatch";
import type { ImportOutcome } from "../domain/importOutcome";
import type { LocalInputLoss } from "../domain/localInputLoss";
import { lostInputReport } from "../domain/lostEdit";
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
    /**
     * Whether the input stays open while the editing lock holds; it ends at a
     * refused commit or is carried to the next readable text.
     */
    readonly keptWhileLocked?: boolean;
    /** The elements the input acts on now, which a patch of the canvas must spare; none when omitted. */
    heldElements?(): HeldElements;
}

/** The names the diagram shows, by registry and business object id. */
export interface ShownElementNames {
    snapshot(): ReadonlyMap<string, string>;
    nameOf(elementId: string): string | undefined;
}

type Resume = (outcome: ImportOutcome) => ResumedInput;

interface CarriedInput {
    readonly resumes: readonly Resume[];
    /** The names the cleared diagram showed, which the user saw while they edited. */
    readonly namesBefore: ReadonlyMap<string, string>;
}

const NOTHING_CARRIED: CarriedInput = { resumes: [], namesBefore: new Map() };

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
    private carried = NOTHING_CARRIED;

    constructor(
        private readonly participants: readonly ImportCarryParticipant[],
        private readonly reporter: Pick<SurfaceReporter, "reportLostEdit" | "reportError">,
        private readonly names: ShownElementNames,
    ) {}

    /** Captures on every clear of `eventBus` until `store` is disposed. */
    listen(store: DisposableStore, eventBus: ClearEventBus): void {
        const capture = (): void => this.captureAll();
        eventBus.on("diagram.clear", CAPTURE_PRIORITY, capture);
        store.add(() => eventBus.off("diagram.clear", capture));
    }

    /** Runs a re-import of the same document and resumes what its clear captured, once. */
    async carryAcross<R>(reimport: () => Promise<R>): Promise<R> {
        this.carried = NOTHING_CARRIED;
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
            this.carried = NOTHING_CARRIED;
        }
    }

    /** What each participant's input acts on now; a participant that throws counts as holding anything. */
    heldInput(): readonly HeldElements[] {
        return this.participants.map((participant) => {
            try {
                return participant.heldElements?.() ?? HOLDS_NOTHING;
            } catch (error) {
                this.reporter.reportError(error);
                return HOLDS_UNKNOWN;
            }
        });
    }

    /**
     * Ends the input the user holds, as a failed re-import would, and reports
     * each loss; input kept while locked stays open.
     */
    endHeldInput(): void {
        this.captureAll((participant) => !participant.keptWhileLocked);
        this.resumeAll("failed");
    }

    private captureAll(
        captures: (participant: ImportCarryParticipant) => boolean = () => true,
    ): void {
        this.carried = NOTHING_CARRIED;
        // Before the captures: cancelling panel input leaves its value in the element.
        const namesBefore = this.namesBeforeClear();
        const resumes: Resume[] = [];
        for (const participant of this.participants.filter(captures)) {
            // A throw here would abort BaseViewer#clear and with it the import.
            try {
                const captured = participant.capture();
                if (captured.resume) {
                    resumes.push(captured.resume.bind(captured));
                }
            } catch (error) {
                this.reporter.reportError(error);
            }
        }
        if (resumes.length > 0) {
            this.carried = { resumes, namesBefore };
        }
    }

    private namesBeforeClear(): ReadonlyMap<string, string> {
        try {
            return this.names.snapshot();
        } catch (error) {
            this.reporter.reportError(error);
            return NOTHING_CARRIED.namesBefore;
        }
    }

    private resumeAll(outcome: ImportOutcome): void {
        const { resumes, namesBefore } = this.carried;
        this.carried = NOTHING_CARRIED;
        for (const resume of resumes) {
            try {
                const losses = resume(outcome);
                // Not awaited: the later participants and the caller go on meanwhile.
                if (losses instanceof Promise) {
                    losses.then(
                        (later) => this.report(later, namesBefore),
                        (error: unknown) => this.reporter.reportError(error),
                    );
                } else {
                    this.report(losses, namesBefore);
                }
            } catch (error) {
                this.reporter.reportError(error);
            }
        }
    }

    private report(
        losses: readonly LocalInputLoss[],
        namesBefore: ReadonlyMap<string, string>,
    ): void {
        for (const loss of losses) {
            const id = loss.elementId;
            const names =
                id === undefined
                    ? {}
                    : { before: namesBefore.get(id), after: this.names.nameOf(id) };
            this.reporter.reportLostEdit(lostInputReport(loss, names));
        }
    }
}

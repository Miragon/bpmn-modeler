import type EventBus from "diagram-js/lib/core/EventBus";
import { DIAGRAM_PATCHED } from "@miragon/bpmn-modeler-types/domain";

import type { EmulatedExtensionHost } from "./emulatedExtensionHost";
import type { SurfaceServices } from "./surfaceServices";

export interface ImportRecord {
    /** The host revision whose text the page imports; -1 for a text the host never held. */
    readonly revision: number;
    /** The undo steps the page held when the import began, which the import clears. */
    readonly undoDepth: number;
    /** `performance.now()` when the import began. */
    readonly startedAt: number;
    doneAt?: number;
    error?: string;
    /** The page patched its canvas to the text instead of importing it. */
    patched?: boolean;
}

interface CommandStackInternals {
    readonly _stack: ReadonlyArray<{ readonly id: unknown }>;
    readonly _stackIdx: number;
}

// One undo reverts every command of one id: an edit and those it nests.
function undoStepsOf(commandStack: CommandStackInternals): number {
    const undoable = commandStack._stack.slice(0, commandStack._stackIdx + 1);
    return new Set(undoable.map((action) => action.id)).size;
}

/** Every import and canvas patch of the live surface, and the host revision the page shows. */
export class ImportLog {
    readonly records: ImportRecord[] = [];
    private represented = 0;
    private readonly waiting: Array<{ readonly text: string; readonly resolve: () => void }> = [];
    private importing: string | undefined;
    private readonly commandStack: CommandStackInternals;
    // A patch clears the stack without `commandStack.changed`, so this still holds the depth before it.
    private depthAtLastChange = 0;

    constructor(surface: SurfaceServices, host: EmulatedExtensionHost) {
        const eventBus = surface.get<EventBus>("eventBus");
        const commandStack = surface.get<CommandStackInternals>("commandStack");
        this.commandStack = commandStack;
        const revisionOf = (text: string) =>
            host.history.findLast((version) => version.text === text)?.revision ?? -1;
        eventBus.on("commandStack.changed", () => {
            this.depthAtLastChange = undoStepsOf(commandStack);
        });
        eventBus.on(DIAGRAM_PATCHED, (event: { xml: string }) => {
            const now = performance.now();
            const record: ImportRecord = {
                revision: revisionOf(event.xml),
                undoDepth: this.depthAtLastChange,
                startedAt: now,
                doneAt: now,
                patched: true,
            };
            this.records.push(record);
            this.depthAtLastChange = 0;
            this.textShown(event.xml, record);
        });
        eventBus.on("import.parse.start", 10_000, (event: { xml: string }) => {
            this.importing = event.xml;
            this.records.push({
                revision: revisionOf(event.xml),
                undoDepth: undoStepsOf(commandStack),
                startedAt: performance.now(),
            });
        });
        eventBus.on("import.done", (event: { error?: unknown }) => {
            const record = this.records.at(-1);
            if (!record) return;
            record.doneAt = performance.now();
            this.depthAtLastChange = 0;
            if (event.error) record.error = String(event.error).slice(0, 160);
            else if (this.importing !== undefined) this.textShown(this.importing, record);
        });
    }

    /** Canvas patches among the records. */
    get patches(): number {
        return this.records.filter((record) => record.patched).length;
    }

    private textShown(text: string, record: ImportRecord): void {
        if (record.revision >= 0) this.represented = record.revision;
        for (const waiter of this.waiting.filter((candidate) => candidate.text === text)) {
            this.waiting.splice(this.waiting.indexOf(waiter), 1);
            waiter.resolve();
        }
    }

    /** The revision of the host text the page imported last. */
    get representedRevision(): number {
        return this.represented;
    }

    /** The undo steps the page holds now. */
    get undoDepth(): number {
        return undoStepsOf(this.commandStack);
    }

    /** Imports that cleared edits the page could still undo. */
    get undoClears(): number {
        return this.records.filter((record) => record.undoDepth > 0).length;
    }

    /** Resolves once the page imported or patched in `text`; rejects after `timeoutMs`. */
    importOf(text: string, timeoutMs: number): Promise<void> {
        return new Promise((resolve, reject) => {
            const timer = setTimeout(
                () => reject(new Error(`The page did not import the text within ${timeoutMs} ms`)),
                timeoutMs,
            );
            this.waiting.push({
                text,
                resolve: () => {
                    clearTimeout(timer);
                    resolve();
                },
            });
        });
    }
}

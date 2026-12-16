import type EventBus from "diagram-js/lib/core/EventBus";

import type { EmulatedExtensionHost } from "./emulatedExtensionHost";
import type { SurfaceServices } from "./surfaceServices";

export interface ImportRecord {
    /** The host revision whose text the page imports; -1 for a text the host never held. */
    readonly revision: number;
    /** The page's undoable edits when the import began, which the import clears. */
    readonly undoDepth: number;
    /** `performance.now()` when the import began. */
    readonly startedAt: number;
    doneAt?: number;
    error?: string;
}

interface CommandStackInternals {
    readonly _stackIdx: number;
}

/** Every import of the live surface, and the host revision the page shows. */
export class ImportLog {
    readonly records: ImportRecord[] = [];
    private represented = 0;
    private readonly waiting: Array<{ readonly text: string; readonly resolve: () => void }> = [];
    private importing: string | undefined;
    private readonly commandStack: CommandStackInternals;

    constructor(surface: SurfaceServices, host: EmulatedExtensionHost) {
        const eventBus = surface.get<EventBus>("eventBus");
        const commandStack = surface.get<CommandStackInternals>("commandStack");
        this.commandStack = commandStack;
        eventBus.on("import.parse.start", 10_000, (event: { xml: string }) => {
            this.importing = event.xml;
            this.records.push({
                revision:
                    host.history.findLast((version) => version.text === event.xml)?.revision ?? -1,
                undoDepth: commandStack._stackIdx + 1,
                startedAt: performance.now(),
            });
        });
        eventBus.on("import.done", (event: { error?: unknown }) => {
            const record = this.records.at(-1);
            if (!record) return;
            record.doneAt = performance.now();
            if (event.error) record.error = String(event.error).slice(0, 160);
            else if (record.revision >= 0) this.represented = record.revision;
            const imported = this.importing;
            for (const waiter of this.waiting.filter((candidate) => candidate.text === imported)) {
                this.waiting.splice(this.waiting.indexOf(waiter), 1);
                waiter.resolve();
            }
        });
    }

    /** The revision of the host text the page imported last. */
    get representedRevision(): number {
        return this.represented;
    }

    /** The edits the page can undo now. */
    get undoDepth(): number {
        return this.commandStack._stackIdx + 1;
    }

    /** Imports that cleared edits the page could still undo. */
    get undoClears(): number {
        return this.records.filter((record) => record.undoDepth > 0).length;
    }

    /** Resolves once the page imported `text`; rejects after `timeoutMs`. */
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

import { describe, expect, it } from "vitest";

import {
    Command,
    DocumentImportedCommand,
    SyncDocumentCommand,
} from "@miragon/bpmn-modeler-shared";

import { createTestHost } from "../../testing";
import { dispatchInDocumentOrder } from "./orderedDocumentDispatch";

const EDITOR = "file:///w/a.bpmn";

function setup() {
    const { store, openEditor } = createTestHost();
    const handle = openEditor("/w/a.bpmn");
    const written: string[] = [];
    const fire = (message: Command, beforeWrite: Promise<void> = Promise.resolve()) =>
        dispatchInDocumentOrder(store, EDITOR, handle, message, async () => {
            await beforeWrite;
            if (message instanceof SyncDocumentCommand) {
                if (!store.isHostDocumentRevisionCurrent(EDITOR, message.documentRevision)) return;
                written.push(message.content);
                handle.content = message.content;
            } else {
                written.push(message.type);
            }
        });
    return { store, handle, written, fire };
}

function sync(content: string, documentRevision = 0): SyncDocumentCommand {
    return new SyncDocumentCommand(content, documentRevision);
}

function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => (resolve = r));
    return { promise, resolve };
}

describe("dispatchInDocumentOrder", () => {
    it("applies a newer sync only after a slower earlier sync finished", async () => {
        const { written, fire } = setup();
        const slowWrite = deferred();

        const first = fire(sync("first"), slowWrite.promise);
        const second = fire(sync("second"));
        await Promise.resolve();
        expect(written).toEqual([]);

        slowWrite.resolve();
        await Promise.all([first, second]);

        expect(written).toEqual(["first", "second"]);
    });

    // The handler answers it stale, which is where the user is told of the drop.
    it("hands a sync based on an outdated host revision to its handler and records nothing", async () => {
        const { store, handle } = setup();
        store.markHostDocumentUpdated(EDITOR);
        const handled: string[] = [];

        await dispatchInDocumentOrder(store, EDITOR, handle, sync("stale", 0), async () => {
            handled.push("stale");
        });

        expect(handled).toEqual(["stale"]);
        expect(store.isLatestDocumentSyncApplied(EDITOR, handle)).toBe(true);
    });

    it("does not record syncs whose revision went stale while they waited", async () => {
        const { store, handle, fire } = setup();
        const slowWrite = deferred();

        const first = fire(sync("first"), slowWrite.promise);
        const queued = fire(sync("queued"));
        store.markHostDocumentUpdated(EDITOR);
        handle.content = "external";
        slowWrite.resolve();
        await Promise.all([first, queued]);

        expect(store.isLatestDocumentSyncApplied(EDITOR, handle)).toBe(true);
    });

    // Reported earlier, the import would let go of the text the queued sync is merged against.
    it("dispatches the page's import report only after the syncs it posted before", async () => {
        const { written, fire } = setup();
        const slowWrite = deferred();

        const pendingSync = fire(sync("first"), slowWrite.promise);
        const report = fire(new DocumentImportedCommand(1));
        await Promise.resolve();
        expect(written).toEqual([]);
        slowWrite.resolve();
        await Promise.all([pendingSync, report]);

        expect(written).toEqual(["first", "DocumentImportedCommand"]);
    });

    it("dispatches other messages without waiting for queued syncs", async () => {
        const { written, fire } = setup();
        const slowWrite = deferred();

        const pendingSync = fire(sync("first"), slowWrite.promise);
        await fire({ type: "GetBpmnFileCommand" } as Command);

        expect(written).toEqual(["GetBpmnFileCommand"]);
        slowWrite.resolve();
        await pendingSync;
    });
});

import { describe, expect, it, vi } from "vitest";

import {
    Command,
    DocumentImportedCommand,
    LogErrorCommand,
    SyncDocumentCommand,
} from "@miragon/bpmn-modeler-shared";

import { RecordingNotifier } from "../../../testing";
import { DocumentSyncOutcome } from "../../domain/documentWrite";
import { WatchedWrite } from "../../service/DroppedEditNotices";
import {
    displayDocumentHandler,
    documentImportedHandler,
    failedExportHandler,
    syncDocumentHandler,
} from "./documentMessageHandlers";

const EDITOR = "file:///work/decision.dmn";
const GET_FILE: Command = { type: "GetDmnFileCommand" } as Command;

function createService(rendered = true) {
    return {
        registerSession: vi.fn(),
        disposeSession: vi.fn(),
        display: vi.fn().mockResolvedValue(rendered),
        sync: vi.fn().mockResolvedValue("applied"),
    };
}

function recordingStore(steps: string[] = []) {
    return { pageAskedForDocument: (editorId: string) => steps.push(`asked ${editorId}`) };
}

describe("displayDocumentHandler", () => {
    it("logs readiness only when the document actually rendered", async () => {
        const service = createService();
        const notifier = new RecordingNotifier();

        await displayDocumentHandler(
            service,
            notifier,
            "Dmn modeler is ready",
            recordingStore(),
        )(GET_FILE, EDITOR);

        expect(service.display).toHaveBeenCalledWith(EDITOR);
        expect(notifier.logged("debug")).toEqual(["Dmn modeler is ready"]);
    });

    it("does not log when rendering was skipped", async () => {
        const notifier = new RecordingNotifier();

        await displayDocumentHandler(
            createService(false),
            notifier,
            "ready",
            recordingStore(),
        )(GET_FILE, EDITOR);

        expect(notifier.logs).toEqual([]);
    });

    it("tells the store the page asked for its document before it renders it", async () => {
        const steps: string[] = [];
        const service = createService();
        service.display.mockImplementation(async (editorId: string) => {
            steps.push(`rendered ${editorId}`);
            return true;
        });

        await displayDocumentHandler(
            service,
            new RecordingNotifier(),
            "ready",
            recordingStore(steps),
        )(GET_FILE, EDITOR);

        expect(steps).toEqual([`asked ${EDITOR}`, `rendered ${EDITOR}`]);
    });
});

/** Records each watched write with the outcome reported for it. */
class RecordingDroppedEdits {
    readonly reports: { editorId: string; write: WatchedWrite; outcome?: DocumentSyncOutcome }[] =
        [];
    readonly failedExports: string[] = [];

    watchWrite(editorId: string, write: WatchedWrite) {
        const report: (typeof this.reports)[number] = { editorId, write };
        this.reports.push(report);
        return (outcome: DocumentSyncOutcome) => {
            report.outcome = outcome;
        };
    }

    reportFailedExport(editorId: string): void {
        this.failedExports.push(editorId);
    }
}

describe("syncDocumentHandler", () => {
    it.each([
        { base: undefined, syncId: undefined },
        { base: "<imported/>", syncId: "page:1" },
    ])(
        "forwards the editor id, content, document revision, base $base and id $syncId to sync",
        async ({ base, syncId }) => {
            const service = createService();

            await syncDocumentHandler(service, new RecordingDroppedEdits())(
                new SyncDocumentCommand("<dmn/>", 3, base, syncId),
                EDITOR,
            );

            expect(service.sync).toHaveBeenCalledWith(EDITOR, "<dmn/>", 3, base, syncId);
        },
    );

    it.each<DocumentSyncOutcome>(["stale", "refused", "applied"])(
        "reports the %s outcome of the sync with the write it answers",
        async (outcome) => {
            const service = createService();
            service.sync.mockResolvedValue(outcome);
            const droppedEdits = new RecordingDroppedEdits();

            await syncDocumentHandler(service, droppedEdits)(
                new SyncDocumentCommand("<dmn/>", 3),
                EDITOR,
            );

            expect(droppedEdits.reports).toEqual([
                {
                    editorId: EDITOR,
                    write: { content: "<dmn/>", documentRevision: 3, via: "sync" },
                    outcome,
                },
            ]);
        },
    );
});

describe("failedExportHandler", () => {
    it("reports an export the page marks documentSyncFailed", async () => {
        const droppedEdits = new RecordingDroppedEdits();

        await failedExportHandler(droppedEdits)(
            new LogErrorCommand("Failed to sync", undefined, { documentSyncFailed: true }),
            EDITOR,
        );

        expect(droppedEdits.failedExports).toEqual([EDITOR]);
    });

    it("ignores any other logged error", async () => {
        const droppedEdits = new RecordingDroppedEdits();

        await failedExportHandler(droppedEdits)(new LogErrorCommand("Something else"), EDITOR);

        expect(droppedEdits.failedExports).toEqual([]);
    });
});

describe("documentImportedHandler", () => {
    it.each<{ case: string; report: DocumentImportedCommand; patched: boolean }>([
        { case: "imported", report: new DocumentImportedCommand(4, 1200), patched: false },
        {
            case: "patched its canvas to",
            report: new DocumentImportedCommand(4, 1200, true),
            patched: true,
        },
        {
            case: "imported, from a page that does not report patches",
            report: {
                type: "DocumentImportedCommand",
                documentRevision: 4,
                importMs: 1200,
            } as DocumentImportedCommand,
            patched: false,
        },
    ])(
        "tells the store which revision the page $case, and how long it took",
        async ({ report, patched }) => {
            const reports: [string, number, number, boolean | undefined][] = [];

            await documentImportedHandler({
                pageImported: (editorId, documentRevision, importMs, wasPatched) =>
                    reports.push([editorId, documentRevision, importMs, wasPatched]),
            })(report, EDITOR);

            expect(reports).toEqual([[EDITOR, 4, 1200, patched]]);
        },
    );
});

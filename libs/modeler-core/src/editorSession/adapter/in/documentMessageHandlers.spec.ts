import { describe, expect, it, vi } from "vitest";

import {
    Command,
    EditorHistoryStep,
    LogErrorCommand,
    type ReportedHistoryMoves,
    SyncDocumentCommand,
    TakeOwnHistoryStepCommand,
} from "@miragon/bpmn-modeler-shared";

import { RecordingNotifier } from "../../../testing";
import { DocumentSyncOutcome } from "../../domain/documentWrite";
import { WatchedWrite } from "../../service/DroppedEditNotices";
import {
    displayDocumentHandler,
    failedExportHandler,
    syncDocumentHandler,
    takeOwnHistoryStepHandler,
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

describe("displayDocumentHandler", () => {
    it("logs readiness only when the document actually rendered", async () => {
        const service = createService();
        const notifier = new RecordingNotifier();

        await displayDocumentHandler(service, notifier, "Dmn modeler is ready")(GET_FILE, EDITOR);

        expect(service.display).toHaveBeenCalledWith(EDITOR);
        expect(notifier.logged("debug")).toEqual(["Dmn modeler is ready"]);
    });

    it("does not log when rendering was skipped", async () => {
        const notifier = new RecordingNotifier();

        await displayDocumentHandler(createService(false), notifier, "ready")(GET_FILE, EDITOR);

        expect(notifier.logs).toEqual([]);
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
    it("forwards the editor id, content and document revision to sync", async () => {
        const service = createService();

        await syncDocumentHandler(service, new RecordingDroppedEdits())(
            new SyncDocumentCommand("<dmn/>", 3),
            EDITOR,
        );

        expect(service.sync).toHaveBeenCalledWith(EDITOR, "<dmn/>", 3, []);
    });

    it.each<[string, unknown, ReportedHistoryMoves]>([
        ["the moves that made the content", ["undo", "execute"], ["undo", "execute"]],
        ["a list with an unknown move as unreadable", ["execute", "clear"], "unreadable"],
    ])("forwards %s", async (_case, historyMoves, forwarded) => {
        const service = createService();
        const sync = {
            ...new SyncDocumentCommand("<bpmn/>", 3),
            historyMoves,
        } as SyncDocumentCommand;

        await syncDocumentHandler(service, new RecordingDroppedEdits())(sync, EDITOR);

        expect(service.sync).toHaveBeenCalledWith(EDITOR, "<bpmn/>", 3, forwarded);
    });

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
    it("reports an export the page marks documentSyncFailed", () => {
        const droppedEdits = new RecordingDroppedEdits();

        failedExportHandler(droppedEdits)(
            new LogErrorCommand("Failed to sync", undefined, { documentSyncFailed: true }),
            EDITOR,
        );

        expect(droppedEdits.failedExports).toEqual([EDITOR]);
    });

    it("ignores any other logged error", () => {
        const droppedEdits = new RecordingDroppedEdits();

        failedExportHandler(droppedEdits)(new LogErrorCommand("Something else"), EDITOR);

        expect(droppedEdits.failedExports).toEqual([]);
    });
});

describe("takeOwnHistoryStepHandler", () => {
    class RecordingSteps {
        readonly taken: Array<[string, EditorHistoryStep]> = [];

        async takeOwnHistoryStep(editorId: string, step: EditorHistoryStep): Promise<void> {
            this.taken.push([editorId, step]);
        }
    }

    it("takes the step the page asks for", async () => {
        const steps = new RecordingSteps();

        await takeOwnHistoryStepHandler(steps)(new TakeOwnHistoryStepCommand("redo"), EDITOR);

        expect(steps.taken).toEqual([[EDITOR, "redo"]]);
    });

    it("ignores a step it does not know", async () => {
        const steps = new RecordingSteps();
        const unknown = {
            type: "TakeOwnHistoryStepCommand",
            step: "rewind",
        } as unknown as TakeOwnHistoryStepCommand;

        await takeOwnHistoryStepHandler(steps)(unknown, EDITOR);

        expect(steps.taken).toEqual([]);
    });
});

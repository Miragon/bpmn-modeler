import { describe, expect, it } from "vitest";

import { OwnHistoryStepUnavailableQuery } from "@miragon/bpmn-modeler-shared";

import { createTestHost, FakeEditorHandle, holdNext } from "../../testing";
import { EditorDocumentSync } from "./EditorDocumentSync";
import { OwnEditHistories } from "./OwnEditHistories";

const PATH = "/work/order.bpmn";
const T0 = '<task name="Check order"/>\n';
const T1 = '<task name="Ship order"/>\n';
const T2 = '<task name="Pack order"/>\n';
const PEER = '<task name="Verify order"/>\n';

function openWithHistory(content = T0) {
    const host = createTestHost();
    const sync = new EditorDocumentSync(
        host.store,
        host.documents,
        undefined,
        new OwnEditHistories(),
    );
    const editor = host.openEditor(PATH, content);
    sync.register(editor.id);
    sync.read(editor.id, false);
    return { host, sync, editor };
}

/** An outside change as the render participant takes it: the document changes, then the core reads it. */
function outsideChange(sync: EditorDocumentSync, editor: FakeEditorHandle, content: string): void {
    editor.content = content;
    sync.read(editor.id, true);
}

describe("taking a step of the own-edit history", () => {
    it("writes the earlier own text at the current revision and advances the revision", async () => {
        const { host, sync, editor } = openWithHistory();
        await sync.sync(editor.id, T1, 0, ["execute"]);

        const outcome = await sync.takeOwnHistoryStep(editor.id, "undo");

        expect(outcome).toEqual({ kind: "taken" });
        expect(editor.content).toBe(T0);
        expect(host.store.currentHostDocumentRevision(editor.id)).toBe(1);
    });

    it("walks the history back and forth one own edit at a time", async () => {
        const { sync, editor } = openWithHistory();
        await sync.sync(editor.id, T1, 0, ["execute"]);
        await sync.sync(editor.id, T2, 0, ["execute"]);
        const contents: string[] = [];

        for (const step of ["undo", "undo", "redo", "redo"] as const) {
            await sync.takeOwnHistoryStep(editor.id, step);
            contents.push(editor.content);
        }

        expect(contents).toEqual([T1, T0, T1, T2]);
    });

    it("answers unavailable at the end of the history, and writes nothing", async () => {
        const { host, sync, editor } = openWithHistory();
        await sync.sync(editor.id, T1, 0, ["execute"]);

        const outcome = await sync.takeOwnHistoryStep(editor.id, "redo");

        expect(outcome).toEqual({ kind: "unavailable" });
        expect(editor.content).toBe(T1);
        expect(host.store.currentHostDocumentRevision(editor.id)).toBe(0);
    });

    it("answers the outside change for a document that no longer holds the own text", async () => {
        const { sync, editor } = openWithHistory();
        await sync.sync(editor.id, T1, 0, ["execute"]);
        editor.content = PEER;

        const outcome = await sync.takeOwnHistoryStep(editor.id, "undo");

        expect(outcome).toEqual({ kind: "unavailable", tells: "outsideChange" });
        expect(editor.content).toBe(PEER);
    });

    it("keeps the cursor where a write the host refused leaves it", async () => {
        const { sync, editor } = openWithHistory();
        await sync.sync(editor.id, T1, 0, ["execute"]);
        editor.refusesWrites = true;

        expect(await sync.takeOwnHistoryStep(editor.id, "undo")).toEqual({ kind: "unavailable" });
        editor.refusesWrites = false;

        expect(await sync.takeOwnHistoryStep(editor.id, "undo")).toEqual({ kind: "taken" });
        expect(editor.content).toBe(T0);
    });

    it("never reverts a peer's change that landed during its write", async () => {
        const { sync, editor } = openWithHistory();
        await sync.sync(editor.id, T1, 0, ["execute"]);
        editor.changeDuringWrite = (content) => (content === T0 ? PEER : undefined);
        editor.onDidChangeDocument(() => {
            if (editor.content === PEER) sync.read(editor.id, true);
        });

        const outcome = await sync.takeOwnHistoryStep(editor.id, "undo");
        editor.changeDuringWrite = undefined;

        expect(outcome).toEqual({ kind: "unavailable", tells: "outsideChange" });
        expect(editor.content).toBe(PEER);
        expect(await sync.takeOwnHistoryStep(editor.id, "undo")).toEqual({ kind: "unavailable" });
        expect(editor.content).toBe(PEER);
    });

    it("counts no step whose revision moved during its write", async () => {
        const { host, sync, editor } = openWithHistory();
        await sync.sync(editor.id, T1, 0, ["execute"]);
        const write = holdNext(editor, "writeContent");

        const taking = sync.takeOwnHistoryStep(editor.id, "undo");
        await write.reached;
        outsideChange(sync, editor, PEER);
        write.release();

        expect(await taking).toEqual({ kind: "unavailable", tells: "outsideChange" });
        expect(host.store.currentHostDocumentRevision(editor.id)).toBe(1);
    });

    it("answers unavailable without a history", async () => {
        const host = createTestHost();
        const sync = new EditorDocumentSync(host.store, host.documents);
        const editor = host.openEditor(PATH, T0);
        sync.register(editor.id);
        await sync.sync(editor.id, T1, 0, ["execute"]);

        expect(sync.keepsOwnHistory()).toBe(false);
        expect(await sync.takeOwnHistoryStep(editor.id, "undo")).toEqual({ kind: "unavailable" });
        expect(editor.content).toBe(T1);
    });

    it("counts a step written while its editor closed for the document's next editor", async () => {
        const { host, sync, editor } = openWithHistory();
        await sync.sync(editor.id, T1, 0, ["execute"]);
        await sync.sync(editor.id, T2, 0, ["execute"]);
        const held = holdNext(editor, "writeContent");
        const taken = sync.takeOwnHistoryStep(editor.id, "undo");
        await held.reached;
        host.store.unregister(editor.id, editor);
        sync.dispose(editor.id);
        held.release();

        await taken;
        const next = host.openEditor(PATH, T1);
        sync.register(next.id);
        expect(await sync.takeOwnHistoryStep(next.id, "undo")).toEqual({ kind: "taken" });
        expect(next.content).toBe(T0);
    });
});

describe("running a step of the own-edit history for the page", () => {
    it("renders the text it took, and tells the page nothing", async () => {
        const { sync, editor } = openWithHistory();
        await sync.sync(editor.id, T1, 0, ["execute"]);
        const rendered: string[] = [];

        await sync.runOwnHistoryStep(editor.id, "undo", async () => {
            rendered.push(editor.content);
        });

        expect(rendered).toEqual([T0]);
        expect(editor.postedOfType("OwnHistoryStepUnavailableQuery")).toEqual([]);
    });

    it("tells the page it found no step, with what the history owes", async () => {
        const { sync, editor } = openWithHistory();
        await sync.sync(editor.id, T1, 0, ["execute"]);
        outsideChange(sync, editor, PEER);

        await sync.runOwnHistoryStep(editor.id, "undo", async () => {
            throw new Error("nothing to render");
        });

        expect(editor.postedOfType("OwnHistoryStepUnavailableQuery")).toEqual([
            new OwnHistoryStepUnavailableQuery("undo", "outsideChange"),
        ]);
    });

    it("renders and tells nothing once its editor closed while the step was written", async () => {
        const { host, sync, editor } = openWithHistory();
        await sync.sync(editor.id, T1, 0, ["execute"]);
        const held = holdNext(editor, "writeContent");
        let rendered = false;

        const run = sync.runOwnHistoryStep(editor.id, "undo", async () => {
            rendered = true;
        });
        await held.reached;
        host.store.unregister(editor.id, editor);
        sync.dispose(editor.id);
        held.release();

        await expect(run).resolves.toBeUndefined();
        expect(rendered).toBe(false);
        expect(editor.postedOfType("OwnHistoryStepUnavailableQuery")).toEqual([]);
    });
});

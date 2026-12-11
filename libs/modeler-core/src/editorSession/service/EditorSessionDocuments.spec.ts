import { describe, expect, it, vi } from "vitest";

import { FakeEditorHandle, RecordingNotifier } from "../../testing";
import { EditorSessionDocuments } from "./EditorSessionDocuments";
import { EditorSessionStore } from "./EditorSessionStore";

function openOrder() {
    const editorStore = new EditorSessionStore(() => undefined);
    const order = new FakeEditorHandle("/work/order.bpmn", { content: "<order/>" });
    editorStore.register(order);
    // The host counts its own changes as the render participant does when it reads them.
    order.onDidChangeDocument(() => {
        if (editorStore.isCurrentEditorSession(order.id, order)) {
            editorStore.markHostDocumentUpdated(order.id);
        }
    });
    const notifier = new RecordingNotifier();
    return {
        editorStore,
        order,
        notifier,
        writeContent: vi.spyOn(order, "writeContent"),
        document: new EditorSessionDocuments(editorStore, notifier),
    };
}

describe("EditorSessionDocuments", () => {
    it("hands the editor a write at the current host revision together with that revision", async () => {
        const { editorStore, order, writeContent, document } = openOrder();
        const revision = editorStore.markHostDocumentUpdated(order.id);

        await expect(document.write(order.id, "<edited/>", revision)).resolves.toBe("applied");
        expect(order.content).toBe("<edited/>");
        expect(writeContent).toHaveBeenCalledWith("<edited/>", revision);
    });

    // IntelliJ refuses this while the host change has not reached the webview.
    it("writes content without a revision after a host change, as VS Code does", async () => {
        const { editorStore, order, writeContent, document } = openOrder();
        editorStore.markHostDocumentUpdated(order.id);

        await expect(document.write(order.id, "<migrated/>")).resolves.toBe("applied");
        expect(order.content).toBe("<migrated/>");
        expect(writeContent).toHaveBeenCalledWith("<migrated/>", undefined);
    });

    describe("a write the editor refused", () => {
        it("is stale when a host change moved the revision while it was written, and says so in the log", async () => {
            const { editorStore, order, notifier, document } = openOrder();
            order.changeDuringWrite = () => "<peer/>";

            await expect(document.write(order.id, "<edited/>", 0)).resolves.toBe("stale");
            expect(order.content).toBe("<peer/>");
            expect(editorStore.currentHostDocumentRevision(order.id)).toBe(1);
            expect(notifier.logs).toEqual([
                {
                    level: "info",
                    message:
                        "order.bpmn: the editor refused a write made against revision 0: the file changed to revision 1 while it was written.",
                },
            ]);
        });

        it("stays refused when the revision did not move", async () => {
            const { order, notifier, document } = openOrder();
            order.refusesWrites = true;

            await expect(document.write(order.id, "<edited/>", 0)).resolves.toBe("refused");
            expect(notifier.logs).toEqual([]);
        });

        it("stays refused for a write without a revision", async () => {
            const { order, notifier, document } = openOrder();
            order.changeDuringWrite = () => "<peer/>";

            await expect(document.write(order.id, "<migrated/>")).resolves.toBe("refused");
            expect(notifier.logs).toEqual([]);
        });

        it.each([
            [
                "closed",
                (store: EditorSessionStore, order: FakeEditorHandle) =>
                    store.unregister(order.id, order),
            ],
            [
                "replaced",
                (store: EditorSessionStore, order: FakeEditorHandle) => {
                    store.register(
                        new FakeEditorHandle("/work/order.bpmn", { content: "<peer/>" }),
                    );
                    // Past the write's revision, so only the session check keeps it refused.
                    store.markHostDocumentUpdated(order.id);
                },
            ],
        ])("stays refused when the session was %s while it was written", async (_case, end) => {
            const { editorStore, order, notifier, document } = openOrder();
            order.changeDuringWrite = () => {
                end(editorStore, order);
                return "<peer/>";
            };

            await expect(document.write(order.id, "<edited/>", 0)).resolves.toBe("refused");
            expect(notifier.logs).toEqual([]);
        });
    });
});

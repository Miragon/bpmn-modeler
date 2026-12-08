import { SYNC_DEBOUNCE_MS } from "@miragon/bpmn-modeler-editor-chrome";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type { Shape } from "diagram-js/lib/model/Types";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DESIGN_IQ_SAVE_DEBOUNCE_MS } from "../testing/designIqSavePolicy";
import { dragElement, labelText } from "../testing/editorGestures";
import { foreignSerialization, moveShape, renameElement } from "../testing/peerEdits";
import { pause, SYNC_WAIT } from "../testing/syncTiming";
import { WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

describe("the extension host's save flush", () => {
    let webview: WebviewUnderTest | undefined;

    afterEach(() => {
        const unhandledPageErrors = webview?.unhandledPageErrors() ?? [];
        webview?.dispose();
        webview = undefined;
        expect(unhandledPageErrors).toEqual([]);
    });

    it("writes a local edit still inside the sync debounce as a flushed, accepted export", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        const { host } = webview;

        await dragElement("Task_ShipOrder", { dx: 0, dy: 120 });
        const releasedAt = performance.now();
        const flush = await host.saveFlush();

        expect(flush).toMatchObject({
            trigger: "explicit",
            status: "flushed",
            replied: true,
            decision: "writeExport",
            outcome: "accepted",
            documentRevision: 0,
            hostRevision: 0,
        });
        expect(flush?.requestedAt).toBeLessThan(releasedAt + SYNC_DEBOUNCE_MS);
        expect(host.syncs).toEqual([]);
        const task = webview.surface
            .get<ElementRegistry>("elementRegistry")
            .get("Task_ShipOrder") as Shape;
        expect(host.text).toContain(
            `<dc:Bounds x="${task.x}" y="${task.y}" width="100" height="80" />`,
        );
        expect(host.isDirty).toBe(false);
        // The save leaves the page's debounce armed (flushResponder.ts:39): its sync changes nothing.
        await vi.waitFor(() => expect(host.syncs).toHaveLength(1), SYNC_WAIT);
        expect(host.syncs[0]).toMatchObject({ outcome: "accepted", content: flush?.content });
        expect(host.isDirty).toBe(false);
        expect(host.history.map((version) => version.cause)).toEqual(["opened", "webviewWrite"]);
    });

    it("decides unavailable when the page's reply misses the 500 ms timeout; its sync still lands", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        const { host } = webview;
        const openedText = host.text;

        await dragElement("Task_ShipOrder", { dx: 0, dy: 120 });
        host.setLatency({ hostToWebviewMs: 100, webviewToHostMs: 600 });
        const flush = await host.saveFlush();

        expect(flush).toMatchObject({
            status: "unavailable",
            replied: false,
            decision: "unavailable",
            outcome: "none",
        });
        expect(host.text).toBe(openedText);
        await vi.waitFor(() => expect(host.hasMessagesInFlight()).toBe(false), SYNC_WAIT);
        expect(host.syncs).toMatchObject([{ outcome: "accepted", documentRevision: 0 }]);
        expect(host.text).not.toBe(openedText);
        expect(host.flushes).toHaveLength(1);
    });

    it("answers host-updated right after a peer write and writes nothing", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        const { host } = webview;
        const peerText = renameElement(host.text, "Task_CheckOrder", "Verify order");

        host.peerWrite(peerText);
        const flush = await host.saveFlush();

        expect(flush).toMatchObject({
            status: "host-updated",
            decision: "keepHostDocument",
            outcome: "none",
            documentRevision: 0,
            hostRevision: 1,
        });
        expect(host.text).toBe(peerText);
        await vi.waitFor(
            () => expect(labelText("Task_CheckOrder")).toBe("Verify order"),
            SYNC_WAIT,
        );
    });

    it("drops a flushed export whose reply reaches the host after a peer write", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        const { host } = webview;
        const peerText = renameElement(host.text, "Task_CheckOrder", "Verify order");

        await dragElement("Task_ShipOrder", { dx: 0, dy: 120 });
        // The page replies before the peer's push reaches it; the reply reaches the host after the peer write.
        host.setLatency({ hostToWebviewMs: 20, webviewToHostMs: 300 });
        const saved = host.saveFlush();
        await pause(100);
        host.peerWrite(peerText);
        const flush = await saved;

        expect(flush).toMatchObject({
            status: "flushed",
            decision: "writeExport",
            outcome: "dropped",
            documentRevision: 0,
            hostRevision: 1,
        });
        expect(host.droppedWrites[0]).toEqual({
            via: "flush",
            documentRevision: 0,
            content: flush?.content,
            hostText: peerText,
        });
        expect(host.text).toBe(peerText);
    });

    it("answers clean once the peer's write is drawn and writes nothing", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        const { host } = webview;
        const peerText = renameElement(host.text, "Task_CheckOrder", "Verify order");

        host.peerWrite(peerText);
        await vi.waitFor(
            () => expect(labelText("Task_CheckOrder")).toBe("Verify order"),
            SYNC_WAIT,
        );
        const flush = await host.saveFlush();

        expect(flush).toMatchObject({
            status: "clean",
            decision: "awaitSentSyncs",
            outcome: "none",
            documentRevision: 1,
        });
        expect(host.text).toBe(peerText);
        expect(host.syncs).toEqual([]);
    });

    it("saves as designIQ does: once, 300 ms after the last of a burst of peer writes", async () => {
        webview = await WebviewUnderTest.boot(bootstrap, { designIqSaves: true });
        const { host } = webview;
        await pause(DESIGN_IQ_SAVE_DEBOUNCE_MS + 100);
        expect(host.flushes).toEqual([]);

        let lastWriteAt = 0;
        for (const [index, name] of ["Verify order", "Review order", "Approve order"].entries()) {
            if (index > 0) await pause(100);
            host.peerWrite(renameElement(host.text, "Task_CheckOrder", name));
            lastWriteAt = performance.now();
        }

        await vi.waitFor(() => expect(host.flushes).toHaveLength(1), SYNC_WAIT);
        const [flush] = host.flushes;
        // By then the page has drawn the last write.
        expect(flush).toMatchObject({
            trigger: "designIq",
            status: "clean",
            decision: "awaitSentSyncs",
            outcome: "none",
            documentRevision: 3,
            hostRevision: 3,
        });
        expect(flush.requestedAt - lastWriteAt).toBeGreaterThanOrEqual(
            DESIGN_IQ_SAVE_DEBOUNCE_MS - 5,
        );
        await pause(DESIGN_IQ_SAVE_DEBOUNCE_MS * 2);
        expect(host.flushes).toHaveLength(1);
        expect(host.isDirty).toBe(false);
    });

    it("saves as designIQ does: 300 ms after the page's accepted sync", async () => {
        webview = await WebviewUnderTest.boot(bootstrap, { designIqSaves: true });
        const { host } = webview;

        await dragElement("Task_ShipOrder", { dx: 0, dy: 120 });

        await vi.waitFor(() => expect(host.flushes).toHaveLength(1), {
            timeout: SYNC_WAIT.timeout + DESIGN_IQ_SAVE_DEBOUNCE_MS,
            interval: 20,
        });
        const [sync] = host.syncs;
        const [flush] = host.flushes;
        expect(sync.outcome).toBe("accepted");
        expect(flush).toMatchObject({
            trigger: "designIq",
            status: "clean",
            decision: "awaitSentSyncs",
            outcome: "none",
        });
        expect(flush.requestedAt - sync.at).toBeGreaterThanOrEqual(DESIGN_IQ_SAVE_DEBOUNCE_MS - 5);
        await pause(DESIGN_IQ_SAVE_DEBOUNCE_MS * 2);
        expect(host.flushes).toHaveLength(1);
    });

    it("draws a peer's rename and move, also as a serializer without the Camunda package writes them", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        const { host } = webview;
        const registry = webview.surface.get<ElementRegistry>("elementRegistry");
        const elementCount = registry.getAll().length;

        host.peerWrite(renameElement(host.text, "Task_CheckOrder", "Verify order"));
        await vi.waitFor(
            () => expect(labelText("Task_CheckOrder")).toBe("Verify order"),
            SYNC_WAIT,
        );
        host.peerWrite(moveShape(host.text, "Task_ShipOrder", 40, 60));
        await vi.waitFor(
            () => expect(registry.get("Task_ShipOrder")).toMatchObject({ x: 440, y: 220 }),
            SYNC_WAIT,
        );

        const foreign = await foreignSerialization(
            renameElement(host.text, "Task_CheckOrder", "Approve order"),
        );
        host.peerWrite(foreign);

        expect(host.revision).toBe(3);
        await vi.waitFor(
            () => expect(labelText("Task_CheckOrder")).toBe("Approve order"),
            SYNC_WAIT,
        );
        expect(registry.getAll()).toHaveLength(elementCount);
        expect(registry.get("Task_ShipOrder")).toMatchObject({ x: 440, y: 220 });
        expect(host.textAt(3)).toBe(foreign);
        expect(host.history.map((version) => version.revision)).toEqual([0, 1, 2, 3]);
        expect(host.syncs).toEqual([]);
    });
});

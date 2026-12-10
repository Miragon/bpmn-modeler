import { PANEL_INPUT_DEBOUNCE_MS } from "@miragon/bpmn-modeler-properties-panel/debounceInput/flushableDebounceInput";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DESIGN_IQ_SAVE_DEBOUNCE_MS } from "../testing/designIqSavePolicy";
import {
    dragElement,
    labelText,
    selectElement,
    typeIntoPropertiesField,
} from "../testing/editorGestures";
import { peerRenames } from "../testing/peerChange";
import { foreignSerialization, moveShape, nameIn, renameElement } from "../testing/peerEdits";
import { pause, SYNC_WAIT } from "../testing/syncTiming";
import { WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

const TYPED_NAME = "Dispatch order";

describe("the extension host's save flush", () => {
    let webview: WebviewUnderTest | undefined;

    afterEach(() => {
        const unhandledPageErrors = webview?.unhandledPageErrors() ?? [];
        webview?.dispose();
        webview = undefined;
        expect(unhandledPageErrors).toEqual([]);
    });

    it("writes panel input still inside its debounce as a flushed, accepted export", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        const { host } = webview;
        await selectElement("Task_ShipOrder");

        await typeIntoPropertiesField("name", TYPED_NAME);
        const typedAt = performance.now();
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
        expect(flush?.requestedAt).toBeLessThan(typedAt + PANEL_INPUT_DEBOUNCE_MS);
        expect(flush?.content).toContain(`name="${TYPED_NAME}"`);
        expect(host.text).toBe(flush?.content);
        // Applying the input for the save is an edit too: its own sync carries the same content.
        await vi.waitFor(() => expect(host.syncs).toHaveLength(1), SYNC_WAIT);
        expect(host.syncs[0]).toMatchObject({ outcome: "accepted", content: flush?.content });
        expect(host.isDirty).toBe(false);
        expect(host.history.map((version) => version.cause)).toEqual(["opened", "webviewWrite"]);
    });

    it("decides unavailable when the page's reply misses the 500 ms timeout; the input's sync still lands", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        const { host } = webview;
        const openedText = host.text;
        await selectElement("Task_ShipOrder");

        await typeIntoPropertiesField("name", TYPED_NAME);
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
        expect(host.text).toContain(`name="${TYPED_NAME}"`);
        expect(host.flushes).toHaveLength(1);
    });

    it("answers clean right after a peer write: the page imported it on arrival", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        const { host } = webview;
        const peerText = renameElement(host.text, "Task_CheckOrder", "Verify order");

        host.peerWrite(peerText);
        const flush = await host.saveFlush();

        expect(flush).toMatchObject({
            status: "clean",
            decision: "awaitSentSyncs",
            outcome: "none",
            documentRevision: 1,
            hostRevision: 1,
        });
        expect(labelText("Task_CheckOrder")).toBe("Verify order");
        expect(host.text).toBe(peerText);
    });

    it("answers host-updated while a second peer write waits for its throttled import", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        const { host } = webview;
        await peerRenames(webview, "Task_CheckOrder", "Verify order");
        const secondText = renameElement(host.text, "Task_CheckOrder", "Review order");

        host.peerWrite(secondText);
        const flush = await host.saveFlush();

        expect(flush).toMatchObject({
            status: "host-updated",
            decision: "keepHostDocument",
            outcome: "none",
            documentRevision: 1,
            hostRevision: 2,
        });
        expect(host.text).toBe(secondText);
        await vi.waitFor(
            () => expect(labelText("Task_CheckOrder")).toBe("Review order"),
            SYNC_WAIT,
        );
    });

    it("merges a flushed export whose reply reaches the host after a peer write", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        const { host } = webview;
        const peerText = renameElement(host.text, "Task_CheckOrder", "Verify order");
        await selectElement("Task_ShipOrder");

        await typeIntoPropertiesField("name", TYPED_NAME);
        // The page replies before the peer's push reaches it; the reply reaches the host after the peer write.
        host.setLatency({ hostToWebviewMs: 20, webviewToHostMs: 300 });
        const saved = host.saveFlush();
        await pause(100);
        host.peerWrite(peerText);
        const flush = await saved;

        // The input's own sync went out with the reply, crossed the peer write too and was merged first.
        expect(host.syncs).toMatchObject([{ outcome: "merged", documentRevision: 0 }]);
        expect(flush).toMatchObject({
            status: "flushed",
            decision: "writeExport",
            outcome: "alreadyMerged",
            documentRevision: 0,
            hostRevision: 2,
        });
        expect(host.droppedWrites).toEqual([]);
        expect(nameIn(host.text, "Task_CheckOrder")).toBe("Verify order");
        expect(nameIn(host.text, "Task_ShipOrder")).toBe(TYPED_NAME);
        await vi.waitFor(() => {
            expect(labelText("Task_CheckOrder")).toBe("Verify order");
            expect(labelText("Task_ShipOrder")).toBe(TYPED_NAME);
        }, SYNC_WAIT);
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

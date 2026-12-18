import type EventBus from "diagram-js/lib/core/EventBus";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
    HIDDEN_IMPORT_FLOOR_MS,
    IMPORT_THROTTLE_MIN_MS,
} from "@miragon/bpmn-modeler-editor-chrome";

import { labelText, selectElement, typeIntoPropertiesField } from "../testing/editorGestures";
import { renameElement } from "../testing/peerEdits";
import { pause, settle } from "../testing/syncTiming";
import { WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

const RENAMED = "Task_CheckOrder";
const PUSH_INTERVAL_MS = 60;
const STREAM_MS = 2000;

/**
 * A peer who types in a source view sends a push per keystroke. The page must
 * show the latest text at a bounded interval while the pushes keep coming.
 */
describe("a stream of outside changes", () => {
    let webview: WebviewUnderTest | undefined;

    afterEach(() => {
        webview?.dispose();
        webview = undefined;
    });

    it("shows a stream of outside changes at a bounded interval", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        const { host } = webview;
        const importsDoneAt: number[] = [];
        webview.surface
            .get<EventBus>("eventBus")
            .on("import.done", () => importsDoneAt.push(performance.now()));
        let peerNameShownAt: number | undefined;
        const streamStartedAt = performance.now();
        let pushes = 0;

        while (performance.now() - streamStartedAt < STREAM_MS) {
            host.peerWrite(renameElement(host.text, RENAMED, `Verify order ${pushes}`));
            pushes += 1;
            await pause(PUSH_INTERVAL_MS);
            if (peerNameShownAt === undefined && labelText(RENAMED).startsWith("Verify order")) {
                peerNameShownAt = performance.now();
            }
        }
        const lastName = `Verify order ${pushes - 1}`;
        await vi.waitFor(() => expect(labelText(RENAMED)).toBe(lastName), { timeout: 2000 });
        await settle();

        expect(importsDoneAt[0] - streamStartedAt).toBeLessThan(IMPORT_THROTTLE_MIN_MS);
        expect(peerNameShownAt).toBeDefined();
        expect((peerNameShownAt ?? Infinity) - streamStartedAt).toBeLessThan(1000);
        expect(importsDoneAt.length).toBeGreaterThanOrEqual(4);
        expect(importsDoneAt.length).toBeLessThan(pushes);
        expect(webview.unhandledPageErrors()).toEqual([]);
    });

    it("imports a stream into a page kept hidden at the hidden cadence, and its newest text at once on show", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        const { host } = webview;
        host.hidePage();
        let importsDone = 0;
        webview.surface.get<EventBus>("eventBus").on("import.done", () => (importsDone += 1));
        const streamStartedAt = performance.now();
        let pushes = 0;

        while (performance.now() - streamStartedAt < STREAM_MS) {
            host.peerWrite(renameElement(host.text, RENAMED, `Verify order ${pushes}`));
            pushes += 1;
            await pause(PUSH_INTERVAL_MS);
        }
        const importedWhileHidden = importsDone;
        host.showPage();
        const lastName = `Verify order ${pushes - 1}`;
        await vi.waitFor(() => expect(labelText(RENAMED)).toBe(lastName), { timeout: 1000 });
        await settle();

        expect(STREAM_MS).toBeLessThan(HIDDEN_IMPORT_FLOOR_MS);
        expect(importedWhileHidden).toBe(1);
        expect(importsDone).toBe(2);
        expect(host.syncs).toEqual([]);
        expect(webview.unhandledPageErrors()).toEqual([]);
    });

    it("reports one loss for the name typed into the panel while a stream renames its element", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        const { host } = webview;
        await selectElement(RENAMED);
        await typeIntoPropertiesField("name", "Approve order");
        const streamStartedAt = performance.now();
        let pushes = 0;

        while (performance.now() - streamStartedAt < STREAM_MS) {
            host.peerWrite(renameElement(host.text, RENAMED, `Verify order ${pushes}`));
            pushes += 1;
            await pause(PUSH_INTERVAL_MS);
        }
        const lastName = `Verify order ${pushes - 1}`;
        await vi.waitFor(() => expect(labelText(RENAMED)).toBe(lastName), { timeout: 2000 });
        await settle();

        // The user typed once: later pushes find nothing of theirs to drop.
        expect(host.lostEdits).toEqual([
            {
                edit: "panelInput",
                reason: "outsideChange",
                elementId: RENAMED,
                elementName: "Check order",
                text: "Approve order",
            },
        ]);
        expect(webview.unhandledPageErrors()).toEqual([]);
    });
});

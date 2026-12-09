import type EventBus from "diagram-js/lib/core/EventBus";
import { afterEach, describe, expect, it, vi } from "vitest";

import { labelText } from "../testing/editorGestures";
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

        expect(importsDoneAt[0] - streamStartedAt).toBeLessThan(50);
        expect(peerNameShownAt).toBeDefined();
        expect((peerNameShownAt ?? Infinity) - streamStartedAt).toBeLessThan(1000);
        expect(importsDoneAt.length).toBeGreaterThanOrEqual(4);
        expect(importsDoneAt.length).toBeLessThan(pushes);
        expect(webview.unhandledPageErrors()).toEqual([]);
    });
});

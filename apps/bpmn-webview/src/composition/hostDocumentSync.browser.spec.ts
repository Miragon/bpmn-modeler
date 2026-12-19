import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type { Shape } from "diagram-js/lib/model/Types";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
    completeLabelEditing,
    dragElement,
    labelEditorIsOpen,
    labelText,
    selectElement,
    typeIntoLabelEditor,
    typeIntoPropertiesField,
} from "../testing/editorGestures";
import { renameElement } from "../testing/peerEdits";
import { PANEL_SYNC_WAIT, SYNC_WAIT } from "../testing/syncTiming";
import { WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

describe("the webview's document sync with the extension host", () => {
    let webview: WebviewUnderTest | undefined;

    afterEach(() => {
        const unhandledPageErrors = webview?.unhandledPageErrors() ?? [];
        webview?.dispose();
        webview = undefined;
        expect(unhandledPageErrors).toEqual([]);
    });

    it("draws the host's file", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);

        expect(labelText("Task_CheckOrder")).toBe("Check order");
        expect(labelText("Task_ShipOrder")).toBe("Ship order");
        expect(webview.host.revision).toBe(0);
        expect(webview.host.syncs).toEqual([]);
    });

    it("hands a dragged task to the host as an accepted sync", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        const registry = webview.surface.get<ElementRegistry>("elementRegistry");

        await dragElement("Task_ShipOrder", { dx: 0, dy: 120 });
        const releasedAt = performance.now();

        const task = registry.get("Task_ShipOrder") as Shape;
        expect(task.y).toBeGreaterThan(160);
        await vi.waitFor(() => expect(webview?.host.syncs).toHaveLength(1), SYNC_WAIT);
        const [sync] = webview.host.syncs;
        expect(sync).toMatchObject({ outcome: "accepted", documentRevision: 0 });
        // Sent with the change, not after a debounce: the drag's release posts it.
        expect(sync.at - releasedAt).toBeLessThan(100);
        expect(webview.host.text).toContain(
            `<dc:Bounds x="${task.x}" y="${task.y}" width="100" height="80" />`,
        );
    });

    it("hands a label typed into the label editor to the host once the editor completes", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);

        await typeIntoLabelEditor("Task_CheckOrder", "Review order");
        expect(labelEditorIsOpen()).toBe(true);
        await completeLabelEditing();

        expect(labelEditorIsOpen()).toBe(false);
        await vi.waitFor(() => expect(webview?.host.syncs).toHaveLength(1), SYNC_WAIT);
        expect(webview.host.syncs[0].outcome).toBe("accepted");
        expect(webview.host.text).toContain('name="Review order"');
    });

    it("hands input typed into the properties panel to the host", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);

        await selectElement("Task_ShipOrder");
        await typeIntoPropertiesField("name", "Dispatch order");

        await vi.waitFor(
            () => expect(webview?.host.text).toContain('name="Dispatch order"'),
            PANEL_SYNC_WAIT,
        );
        expect(webview.host.syncs.every((sync) => sync.outcome === "accepted")).toBe(true);
    });

    it("draws a peer's rename and advances the host revision", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);

        webview.host.peerWrite(renameElement(webview.host.text, "Task_CheckOrder", "Verify order"));

        expect(webview.host.revision).toBe(1);
        await vi.waitFor(
            () => expect(labelText("Task_CheckOrder")).toBe("Verify order"),
            SYNC_WAIT,
        );
        expect(webview.host.syncs).toEqual([]);
    });
});

// Outside the suite above: its afterEach expects no page error.
describe("the harness's guard against unhandled page errors", () => {
    it("reports an error and a rejection nothing on the page caught", async () => {
        const webview = await WebviewUnderTest.boot(bootstrap);
        try {
            setTimeout(() => {
                throw new Error("thrown by the guard's control");
            });
            void Promise.reject(new Error("rejected by the guard's control"));

            await vi.waitFor(
                () => expect(webview.unhandledPageErrors()).toHaveLength(2),
                SYNC_WAIT,
            );
            expect(webview.unhandledPageErrors()).toEqual(
                expect.arrayContaining([
                    expect.stringContaining("thrown by the guard's control"),
                    expect.stringContaining("rejected by the guard's control"),
                ]),
            );
        } finally {
            webview.dispose();
        }
    });
});

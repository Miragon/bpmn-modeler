import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type { Shape } from "diagram-js/lib/model/Types";
import { afterEach, describe, expect, it, vi } from "vitest";

import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import {
    completeLabelEditing,
    dragElement,
    elementGraphics,
    labelEditorIsOpen,
    selectElement,
    typeIntoLabelEditor,
    typeIntoPropertiesField,
} from "../testing/editorGestures";
import { WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

// The webview exports 300 ms after the last edit, 1 s at most.
const SYNC_WAIT = { timeout: 1500, interval: 20 };
// The panel applies typed input 600 ms after the last key; the export follows.
const PANEL_SYNC_WAIT = { timeout: 2500, interval: 20 };

function labelText(elementId: string): string {
    return elementGraphics(elementId).querySelector("text.djs-label")?.textContent ?? "";
}

describe("the webview's document sync with the extension host", () => {
    let webview: WebviewUnderTest | undefined;

    afterEach(() => {
        webview?.dispose();
        webview = undefined;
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
        expect(sync.at - releasedAt).toBeLessThan(SYNC_WAIT.timeout);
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

        webview.host.peerWrite(
            C7_ORDER_PROCESS_XML.replace('name="Check order"', 'name="Verify order"'),
        );

        expect(webview.host.revision).toBe(1);
        await vi.waitFor(
            () => expect(labelText("Task_CheckOrder")).toBe("Verify order"),
            SYNC_WAIT,
        );
        expect(webview.host.syncs).toEqual([]);
    });
});

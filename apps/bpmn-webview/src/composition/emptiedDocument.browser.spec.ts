import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type { Shape } from "diagram-js/lib/model/Types";
import { afterEach, describe, expect, it, vi } from "vitest";

import { READ_ONLY_BANNER_DELAY_MS } from "@miragon/bpmn-modeler-editor-chrome";
import {
    EDITING_LOCK_SERVICE,
    type EditingLockService,
    initialDiagram,
} from "@miragon/bpmn-modeler-types";

import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import {
    centerOfBox,
    dragElement,
    movePointerInSteps,
    pointer,
    requireElement,
    typeIntoLabelEditor,
} from "../testing/editorGestures";
import { pause, SYNC_QUIET_MS, SYNC_WAIT } from "../testing/syncTiming";
import { WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

/**
 * While an outside change, or the user's own undo, has emptied the document,
 * the page is read-only and says the file is empty; the next valid text makes
 * it editable again. The emulated host posts the blank text at its revision,
 * as the core does for a document that held a model.
 */

const REJECTION_WAIT = { timeout: 2000, interval: 20 };
const BANNER_WAIT = { timeout: READ_ONLY_BANNER_DELAY_MS + 1500, interval: 20 };
const SURFACE_WAIT = { timeout: 10_000, interval: 20 };

const EMPTY_BANNER =
    "This file is empty right now. The diagram is read-only until the file has a diagram again.";
const UNREADABLE_BANNER =
    "This file isn't a valid BPMN diagram right now. The diagram is read-only until the text is valid again.";

// No execution platform and no engine namespace: the editor opens it in Design.
const UNTAGGED_ORDER_PROCESS_XML = C7_ORDER_PROCESS_XML.replace(
    ' xmlns:camunda="http://camunda.org/schema/1.0/bpmn" xmlns:modeler="http://camunda.org/schema/modeler/1.0"',
    "",
)
    .replace(
        ' modeler:executionPlatform="Camunda Platform" modeler:executionPlatformVersion="7.22.0"',
        "",
    )
    .replace(' camunda:historyTimeToLive="180"', "")
    .replace(' camunda:class="com.example.ShipOrder"', "");

const MODELS = [
    { name: "a C7 model", xml: C7_ORDER_PROCESS_XML },
    { name: "an untagged model", xml: UNTAGGED_ORDER_PROCESS_XML },
];

const REFUSED_MOVE = {
    edit: "refusedEdit",
    reason: "documentUnreadable",
    elementId: "Task_ShipOrder",
    elementName: "Ship order",
};

const cutInsideATag = (valid: string) =>
    valid.slice(0, valid.indexOf("<bpmn:serviceTask") + '<bpmn:serviceTask id="Task_Sh'.length);

function banner(): HTMLElement | null {
    return document.querySelector<HTMLElement>("#js-canvas .read-only-banner[role='alert']");
}

function shapeCount(): number {
    return document.querySelectorAll("#js-canvas .djs-shape").length;
}

function panelHost(): HTMLElement | null {
    return document.querySelector<HTMLElement>("#js-properties-panel");
}

function isLocked(webview: WebviewUnderTest): boolean {
    return webview.surface.get<EditingLockService>(EDITING_LOCK_SERVICE).isLocked();
}

function shipOrderY(webview: WebviewUnderTest): number {
    return (webview.surface.get<ElementRegistry>("elementRegistry").get("Task_ShipOrder") as Shape)
        .y;
}

/** Counts every alert the page inserts, so a banner shown twice cannot pass as one. */
function countAlertInsertions(): { readonly count: () => number; readonly stop: () => void } {
    let inserted = 0;
    const observer = new MutationObserver((records) => {
        for (const record of records) {
            for (const node of record.addedNodes) {
                if (node instanceof HTMLElement && node.getAttribute("role") === "alert") {
                    inserted++;
                }
            }
        }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return { count: () => inserted, stop: () => observer.disconnect() };
}

function rejections(webview: WebviewUnderTest): number {
    return webview.host.loggedErrors.filter((message) =>
        message.startsWith("Error receiving message: BpmnFileQuery"),
    ).length;
}

/** A host text the page refuses, an emptied or an unreadable one; resolves once it was refused. */
async function writeRefused(webview: WebviewUnderTest, text: string): Promise<void> {
    const before = rejections(webview);
    webview.host.peerWrite(text);
    await vi.waitFor(() => expect(rejections(webview)).toBe(before + 1), REJECTION_WAIT);
}

describe("a page whose host document was emptied", () => {
    let webview: WebviewUnderTest | undefined;
    let alerts: ReturnType<typeof countAlertInsertions> | undefined;

    afterEach(() => {
        alerts?.stop();
        alerts = undefined;
        webview?.dispose();
        webview = undefined;
    });

    describe.each(MODELS)("on $name", ({ xml }) => {
        it("keeps the last diagram read-only without a reload, says the file is empty, and refuses an edit once", async () => {
            webview = await WebviewUnderTest.boot(bootstrap, { xml });
            const shapesBefore = shapeCount();
            const yBefore = shipOrderY(webview);

            await writeRefused(webview, "");
            expect(isLocked(webview)).toBe(true);
            await vi.waitFor(() => expect(banner()?.textContent).toBe(EMPTY_BANNER), BANNER_WAIT);
            await dragElement("Task_ShipOrder", { dx: 0, dy: 120 });
            await dragElement("Task_ShipOrder", { dx: 0, dy: 120 });
            await pause(SYNC_QUIET_MS);

            expect(webview.reloadCount).toBe(0);
            expect(shapeCount()).toBe(shapesBefore);
            expect(shipOrderY(webview)).toBe(yBefore);
            expect(webview.host.lostEdits).toEqual([REFUSED_MOVE]);
            expect(webview.host.syncs).toEqual([]);
            expect(webview.host.text).toBe("");
        });

        it("edits again once a valid text arrives, and syncs the next edit at its revision", async () => {
            webview = await WebviewUnderTest.boot(bootstrap, { xml });
            await writeRefused(webview, "");
            await vi.waitFor(() => expect(banner()).not.toBeNull(), BANNER_WAIT);

            webview.host.peerWrite(xml);
            await vi.waitFor(() => expect(banner()).toBeNull(), SYNC_WAIT);
            expect(isLocked(webview)).toBe(false);
            await dragElement("Task_ShipOrder", { dx: 0, dy: 120 });

            await vi.waitFor(() => expect(webview!.host.syncs).toHaveLength(1), SYNC_WAIT);
            expect(webview.host.syncs[0]).toMatchObject({
                outcome: "accepted",
                documentRevision: webview.host.revision,
            });
            expect(webview.host.text).not.toBe(xml);
            expect(webview.host.text).toContain("Task_ShipOrder");
            expect(webview.reloadCount).toBe(0);
        });
    });

    it("answers a save with the host's empty text, even after an edit of its own", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        await dragElement("Task_ShipOrder", { dx: 0, dy: 120 });
        await vi.waitFor(() => expect(webview!.host.syncs).toHaveLength(1), SYNC_WAIT);
        await writeRefused(webview, "");

        const flush = await webview.host.saveFlush();

        expect(flush).toMatchObject({ status: "host-updated", outcome: "none" });
        expect(webview.host.text).toBe("");
    });

    it("follows the cause in the one banner through an empty, a cut and an empty text again", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        const validText = webview.host.text;
        alerts = countAlertInsertions();

        await writeRefused(webview, "");
        await vi.waitFor(() => expect(banner()?.textContent).toBe(EMPTY_BANNER), BANNER_WAIT);
        await writeRefused(webview, cutInsideATag(validText));
        await vi.waitFor(() => expect(banner()?.textContent).toBe(UNREADABLE_BANNER), SYNC_WAIT);
        await writeRefused(webview, "");
        await vi.waitFor(() => expect(banner()?.textContent).toBe(EMPTY_BANNER), SYNC_WAIT);

        expect(alerts.count()).toBe(1);
        expect(isLocked(webview)).toBe(true);
        expect(webview.reloadCount).toBe(0);
    });

    it("keeps an open label editor and refuses its commit with its text", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        await typeIntoLabelEditor("Task_CheckOrder", "Review order");

        await writeRefused(webview, "");
        expect(webview.host.lostEdits).toEqual([]);
        await dragElement("Task_ShipOrder", { dx: 0, dy: 120 });
        await pause(SYNC_QUIET_MS);

        // The press commits the label first, so the refused move is the lock's second refusal.
        expect(webview.host.lostEdits).toEqual([
            {
                edit: "refusedEdit",
                reason: "documentUnreadable",
                elementId: "Task_CheckOrder",
                elementName: "Check order",
                text: "Review order",
            },
        ]);
        expect(webview.host.syncs).toEqual([]);
        expect(webview.host.text).toBe("");
    });

    it("ends a move held while the document empties, and reports it", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        const start = centerOfBox(
            requireElement('#js-canvas .djs-element[data-element-id="Task_CheckOrder"]'),
        );
        const halfway = { x: start.x, y: start.y + 60 };

        await pointer.press(start);
        await movePointerInSteps(start, halfway, 3);
        await writeRefused(webview, "");
        await movePointerInSteps(halfway, { x: start.x, y: start.y + 120 }, 3);
        await pointer.release({ x: start.x, y: start.y + 120 });
        await pause(SYNC_QUIET_MS);

        expect(webview.host.lostEdits).toEqual([
            {
                edit: "gesture",
                reason: "importFailed",
                elementId: "Task_CheckOrder",
                elementName: "Check order",
            },
        ]);
        expect(webview.host.syncs).toEqual([]);
    });

    it("leaves a record of the edit whose sync was on its way when the document emptied", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        webview.host.setLatency({ webviewToHostMs: SYNC_QUIET_MS });

        await dragElement("Task_ShipOrder", { dx: 0, dy: 120 });
        await vi.waitFor(() => expect(webview!.host.hasMessagesInFlight()).toBe(true), SYNC_WAIT);
        webview.host.peerWrite("");
        await vi.waitFor(() => expect(webview!.host.syncs).toHaveLength(1), {
            timeout: 4 * SYNC_QUIET_MS,
            interval: 20,
        });
        webview.host.setLatency({ webviewToHostMs: 0 });
        await vi.waitFor(() => expect(isLocked(webview!)).toBe(true), REJECTION_WAIT);

        expect(webview.host.syncs.map((sync) => sync.outcome)).toEqual(["dropped"]);
        expect(webview.host.droppedWrites).toHaveLength(1);
        expect(webview.host.text).toBe("");
    });

    describe("built while the document is empty", () => {
        it("shows an empty canvas, read-only, with the banner and closed mode tabs, until an untagged text arrives", async () => {
            webview = await WebviewUnderTest.boot(bootstrap, { xml: "", drawsNothing: true });
            await vi.waitFor(() => expect(banner()?.textContent).toBe(EMPTY_BANNER), BANNER_WAIT);

            expect(shapeCount()).toBe(0);
            expect(isLocked(webview)).toBe(true);
            expect(panelHost()?.getAttribute("aria-busy")).toBe("true");
            expect(webview.host.syncs).toEqual([]);
            expect(webview.host.text).toBe("");

            webview.host.peerWrite(UNTAGGED_ORDER_PROCESS_XML);
            await vi.waitFor(() => {
                expect(banner()).toBeNull();
                expect(panelHost()?.getAttribute("aria-busy")).toBe("false");
            }, SURFACE_WAIT);
            expect(isLocked(webview)).toBe(false);
            await dragElement("Task_ShipOrder", { dx: 0, dy: 120 });

            await vi.waitFor(() => expect(webview!.host.syncs).toHaveLength(1), SYNC_WAIT);
            expect(webview.host.syncs[0]).toMatchObject({
                outcome: "accepted",
                documentRevision: webview.host.revision,
            });
            expect(webview.reloadCount).toBe(0);
        });

        // Its surface was built for no engine, so a tagged text needs a page for its engine.
        it("reloads once for a tagged text", async () => {
            webview = await WebviewUnderTest.boot(bootstrap, { xml: "", drawsNothing: true });
            await vi.waitFor(() => expect(isLocked(webview!)).toBe(true), BANNER_WAIT);

            webview.host.peerWrite(C7_ORDER_PROCESS_XML);

            await vi.waitFor(() => expect(webview!.reloadCount).toBe(1), SURFACE_WAIT);
        });
    });

    // The host's side of the undo is pinned in modeler-core's EditorDocumentSync spec.
    it("reaches the same state when the user's undo steps back over a new model's scaffold to empty", async () => {
        const scaffold = initialDiagram("c7", "7.22.0");
        webview = await WebviewUnderTest.boot(bootstrap, { xml: scaffold });
        await dragElement("StartEvent_1", { dx: 120, dy: 0 });
        await vi.waitFor(() => expect(webview!.host.syncs).toHaveLength(1), SYNC_WAIT);

        webview.host.peerWrite(scaffold);
        await writeRefused(webview, "");
        await vi.waitFor(() => expect(banner()?.textContent).toBe(EMPTY_BANNER), BANNER_WAIT);
        expect(isLocked(webview)).toBe(true);

        webview.host.peerWrite(scaffold);
        await vi.waitFor(() => expect(banner()).toBeNull(), SYNC_WAIT);
        await dragElement("StartEvent_1", { dx: 120, dy: 0 });
        await vi.waitFor(() => expect(webview!.host.syncs).toHaveLength(2), SYNC_WAIT);
        expect(webview.host.syncs[1]).toMatchObject({
            outcome: "accepted",
            documentRevision: webview.host.revision,
        });
        expect(webview.reloadCount).toBe(0);
    });
});

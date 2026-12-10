import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type { Shape } from "diagram-js/lib/model/Types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { READ_ONLY_BANNER_DELAY_MS } from "@miragon/bpmn-modeler-editor-chrome";
import { EDITING_LOCK_SERVICE, type EditingLockService } from "@miragon/bpmn-modeler-types";

import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import { dragElement, typeIntoLabelEditor } from "../testing/editorGestures";
import { pause, SYNC_QUIET_MS, SYNC_WAIT } from "../testing/syncTiming";
import { WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

/**
 * While the host's text cannot be read, the canvas is read-only and a banner
 * says why; the next readable text makes it editable again.
 */

const REJECTION_WAIT = { timeout: 2000, interval: 20 };
const BANNER_WAIT = { timeout: READ_ONLY_BANNER_DELAY_MS + 1500, interval: 20 };
const SURFACE_WAIT = { timeout: 10_000, interval: 20 };
const REFUSAL_BANNER_WAIT = { timeout: 150, interval: 10 };

const BANNER_TEXT =
    "This file isn't a valid BPMN diagram right now. The diagram is read-only until the text is valid again.";
const REFUSED_MOVE = {
    edit: "refusedEdit",
    reason: "documentUnreadable",
    elementId: "Task_ShipOrder",
    elementName: "Ship order",
};

const WITH_LISTENER_XML = C7_ORDER_PROCESS_XML.replace(
    '<bpmn:userTask id="Task_CheckOrder" name="Check order">',
    `<bpmn:userTask id="Task_CheckOrder" name="Check order">
      <bpmn:extensionElements>
        <camunda:executionListener class="com.example.Audit" event="start" />
      </bpmn:extensionElements>`,
);

const cutInsideATag = (valid: string, cutAfter = "Task_Sh") =>
    valid.slice(0, valid.indexOf("<bpmn:serviceTask") + `<bpmn:serviceTask id="${cutAfter}`.length);

const withoutDiagram = (valid: string) =>
    valid.replace(/\s*<bpmndi:BPMNDiagram[\s\S]*<\/bpmndi:BPMNDiagram>/, "");

function banner(): HTMLElement | null {
    return document.querySelector<HTMLElement>("#js-canvas .read-only-banner[role='alert']");
}

function announcer(): HTMLElement | null {
    return document.querySelector<HTMLElement>("#js-canvas [aria-live='polite']");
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

async function writeUnreadable(webview: WebviewUnderTest, text: string): Promise<void> {
    const before = rejections(webview);
    webview.host.peerWrite(text);
    await vi.waitFor(() => expect(rejections(webview)).toBe(before + 1), REJECTION_WAIT);
}

function shipOrderY(webview: WebviewUnderTest): number {
    return (webview.surface.get<ElementRegistry>("elementRegistry").get("Task_ShipOrder") as Shape)
        .y;
}

function syncsAfter(webview: WebviewUnderTest, from: number) {
    return webview.host.syncs.slice(from);
}

async function selectMode(mode: string): Promise<void> {
    const tab = await vi.waitFor(() => {
        const found = document.querySelector<HTMLElement>(`[data-mode="${mode}"]`);
        expect(found, `the ${mode} tab`).not.toBeNull();
        return found!;
    }, SYNC_WAIT);
    await userEvent.click(tab);
    await vi.waitFor(() => {
        expect(panelHost()?.getAttribute("data-surface-mode")).toBe(mode);
        expect(panelHost()?.getAttribute("aria-busy")).toBe("false");
    }, SURFACE_WAIT);
}

function panelHost(): HTMLElement | null {
    return document.querySelector<HTMLElement>("#js-properties-panel");
}

async function clickElement(id: string): Promise<void> {
    await userEvent.click(
        document.querySelector(`#js-canvas .djs-element[data-element-id="${id}"]`)!,
    );
}

function panelElementId(): string | undefined {
    return document.querySelector<HTMLInputElement>(
        "#js-properties-panel-mount #bio-properties-panel-id",
    )?.value;
}

function switchFailures(webview: WebviewUnderTest): number {
    return webview.host.loggedErrors.filter((message) =>
        message.startsWith("Unable to switch mode"),
    ).length;
}

function isLocked(webview: WebviewUnderTest): boolean {
    return webview.surface.get<EditingLockService>(EDITING_LOCK_SERVICE).isLocked();
}

describe("a canvas whose host text cannot be read", () => {
    let webview: WebviewUnderTest | undefined;
    let alerts: ReturnType<typeof countAlertInsertions> | undefined;

    afterEach(() => {
        alerts?.stop();
        alerts = undefined;
        webview?.dispose();
        webview = undefined;
    });

    it("shows the banner once the delay passed, not at the rejection, and reports nothing", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        alerts = countAlertInsertions();

        await writeUnreadable(webview, cutInsideATag(webview.host.text));
        expect(banner()).toBeNull();
        await vi.waitFor(() => expect(banner()?.textContent).toBe(BANNER_TEXT), BANNER_WAIT);

        expect(alerts.count()).toBe(1);
        expect(webview.host.lostEdits).toEqual([]);
    });

    it("shows one alert through a stream of unreadable texts and a selection", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        const validText = webview.host.text;
        alerts = countAlertInsertions();

        await writeUnreadable(webview, cutInsideATag(validText, "T"));
        await writeUnreadable(webview, cutInsideATag(validText, "Ta"));
        await vi.waitFor(() => expect(banner()).not.toBeNull(), BANNER_WAIT);
        await writeUnreadable(webview, cutInsideATag(validText, "Tas"));
        await userEvent.click(
            document.querySelector('#js-canvas .djs-element[data-element-id="Task_CheckOrder"]')!,
        );
        await writeUnreadable(webview, cutInsideATag(validText, "Task"));

        expect(alerts.count()).toBe(1);
        expect(webview.host.lostEdits).toEqual([]);
        expect(announcer()?.textContent).toBe("");
    });

    it("refuses an edit at once, reports it once and posts nothing", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        const yBefore = shipOrderY(webview);
        await writeUnreadable(webview, cutInsideATag(webview.host.text));
        const syncsBefore = webview.host.syncs.length;
        expect(banner()).toBeNull();

        await dragElement("Task_ShipOrder", { dx: 0, dy: 120 });
        // Well inside the banner's delay, so only the refusal can have shown it.
        await vi.waitFor(() => expect(banner()).not.toBeNull(), REFUSAL_BANNER_WAIT);
        await dragElement("Task_ShipOrder", { dx: 0, dy: 120 });
        await pause(SYNC_QUIET_MS);

        expect(shipOrderY(webview)).toBe(yBefore);
        expect(webview.host.lostEdits).toEqual([REFUSED_MOVE]);
        expect(syncsAfter(webview, syncsBefore)).toEqual([]);
    });

    it("answers a save with the host's text, even after an edit of its own", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        await dragElement("Task_ShipOrder", { dx: 0, dy: 120 });
        await vi.waitFor(() => expect(webview!.host.syncs).toHaveLength(1), SYNC_WAIT);
        const unreadable = cutInsideATag(webview.host.text);
        await writeUnreadable(webview, unreadable);

        const flush = await webview.host.saveFlush();

        expect(flush).toMatchObject({ status: "host-updated", outcome: "none" });
        expect(webview.host.text).toBe(unreadable);
    });

    it("writes no edit over the unreadable text whose sync was in flight when it arrived", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        const unreadable = cutInsideATag(webview.host.text);
        webview.host.setLatency({ webviewToHostMs: SYNC_QUIET_MS });

        await dragElement("Task_ShipOrder", { dx: 0, dy: 120 });
        await vi.waitFor(() => expect(webview!.host.hasMessagesInFlight()).toBe(true), SYNC_WAIT);
        webview.host.peerWrite(unreadable);
        await vi.waitFor(() => expect(webview!.host.syncs).toHaveLength(1), {
            timeout: 4 * SYNC_QUIET_MS,
            interval: 20,
        });
        webview.host.setLatency({ webviewToHostMs: 0 });
        await vi.waitFor(() => expect(rejections(webview!)).toBe(1), REJECTION_WAIT);
        await pause(SYNC_QUIET_MS);

        expect(webview.host.syncs.map((sync) => sync.outcome)).not.toContain("accepted");
        expect(webview.host.text).toBe(unreadable);
        expect(isLocked(webview)).toBe(true);
    });

    it.each([
        { name: "the last good text", next: (valid: string) => valid },
        {
            name: "another valid text",
            next: (valid: string) => valid.replace('name="Check order"', 'name="Verify order"'),
        },
    ])("edits again with $name, says so once, and syncs the next edit", async ({ next }) => {
        webview = await WebviewUnderTest.boot(bootstrap);
        const validText = webview.host.text;
        await writeUnreadable(webview, cutInsideATag(validText));
        await dragElement("Task_ShipOrder", { dx: 0, dy: 120 });
        await vi.waitFor(() => expect(banner()).not.toBeNull(), BANNER_WAIT);

        webview.host.peerWrite(next(validText));
        await vi.waitFor(() => expect(banner()).toBeNull(), SYNC_WAIT);
        expect(announcer()?.textContent).toBe("The diagram can be edited again.");
        const syncsBefore = webview.host.syncs.length;
        await dragElement("Task_ShipOrder", { dx: 0, dy: 120 });

        await vi.waitFor(
            () => expect(syncsAfter(webview!, syncsBefore)).toHaveLength(1),
            SYNC_WAIT,
        );
        expect(webview.host.syncs[syncsBefore]).toMatchObject({
            outcome: "accepted",
            documentRevision: webview.host.revision,
        });
        expect(webview.host.lostEdits).toEqual([REFUSED_MOVE]);
    });

    it("keeps the panel on the clicked element while read-only and once editable again", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        const validText = webview.host.text;
        await writeUnreadable(webview, cutInsideATag(validText));

        await clickElement("Task_CheckOrder");
        await vi.waitFor(() => expect(panelElementId()).toBe("Task_CheckOrder"), SYNC_WAIT);
        webview.host.peerWrite(validText);
        await vi.waitFor(() => expect(isLocked(webview!)).toBe(false), SYNC_WAIT);
        await clickElement("Task_ShipOrder");

        await vi.waitFor(() => expect(panelElementId()).toBe("Task_ShipOrder"), SYNC_WAIT);
    });

    it("keeps the panel on a clicked label's element, and shows the banner, while read-only and once editable again", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        const validText = webview.host.text;
        await clickElement("StartEvent_OrderReceived_label");
        await vi.waitFor(
            () => expect(panelElementId()).toBe("StartEvent_OrderReceived"),
            SYNC_WAIT,
        );
        const errorsBefore = webview.host.loggedErrors.length;

        await writeUnreadable(webview, cutInsideATag(validText));
        await vi.waitFor(() => expect(banner()?.textContent).toBe(BANNER_TEXT), BANNER_WAIT);
        expect(panelElementId()).toBe("StartEvent_OrderReceived");
        webview.host.peerWrite(validText);
        await vi.waitFor(() => expect(banner()).toBeNull(), SYNC_WAIT);

        expect(isLocked(webview)).toBe(false);
        expect(panelElementId()).toBe("StartEvent_OrderReceived");
        expect(webview.host.loggedErrors.slice(errorsBefore)).toEqual([
            expect.not.stringContaining("Cannot read properties"),
        ]);
    });

    // Not across the valid text that ends it: like every re-import, that one closes the items.
    it("keeps an open list item open, and its focused toggle focused, when it turns read-only", async () => {
        webview = await WebviewUnderTest.boot(bootstrap, { xml: WITH_LISTENER_XML });
        await clickElement("Task_CheckOrder");
        const firstItem = await vi.waitFor(() => {
            const found = document.querySelector<HTMLElement>(
                "#js-properties-panel-mount .bio-properties-panel-list-item > [data-entry-id]",
            );
            expect(found).not.toBeNull();
            return found!;
        }, SYNC_WAIT);
        const itemId = firstItem.dataset.entryId!;
        const listHeader = firstItem
            .closest("[data-group-id]")!
            .querySelector<HTMLElement>(":scope > .bio-properties-panel-group-header")!;
        if (!listHeader.classList.contains("open")) await userEvent.click(listHeader);
        const item = () =>
            document.querySelector<HTMLElement>(
                `#js-properties-panel-mount [data-entry-id="${itemId}"]`,
            );
        const itemToggle = () =>
            item()?.querySelector<HTMLElement>(
                ":scope > .bio-properties-panel-collapsible-entry-header > .bio-properties-panel-arrow",
            );
        await userEvent.click(itemToggle()!);
        await vi.waitFor(() => expect(item()?.classList).toContain("open"));
        itemToggle()!.focus();

        await writeUnreadable(webview, cutInsideATag(webview.host.text));

        await vi.waitFor(() => {
            expect(isLocked(webview!)).toBe(true);
            expect(item()?.classList).toContain("open");
        }, SYNC_WAIT);
        expect(document.activeElement).toBe(itemToggle());
    });

    it("announces no return for a text that turned valid before the banner showed", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        const validText = webview.host.text;
        alerts = countAlertInsertions();
        webview.host.peerWrite(cutInsideATag(validText));
        webview.host.peerWrite(validText);

        await vi.waitFor(() => {
            expect(rejections(webview!)).toBe(1);
            expect(isLocked(webview!)).toBe(false);
        }, SYNC_WAIT);

        // The return cancels the banner's timer, so nothing can show after it.
        expect(alerts.count()).toBe(0);
        expect(announcer()?.textContent).toBe("");
    });

    it("keeps the label editor under the lock and reports its text once a drag commits it", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        await typeIntoLabelEditor("Task_CheckOrder", "Review order");

        await writeUnreadable(webview, cutInsideATag(webview.host.text));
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
    });

    it("builds the next surface of a mode switch read-only, until a readable text arrives (a)", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        const validText = webview.host.text;
        const unreadable = cutInsideATag(validText);
        await writeUnreadable(webview, unreadable);
        const syncsBefore = webview.host.syncs.length;

        await selectMode("view");
        await vi.waitFor(() => expect(banner()).not.toBeNull(), BANNER_WAIT);
        await selectMode("implement");
        await pause(SYNC_QUIET_MS);

        expect(isLocked(webview)).toBe(true);
        expect(banner()).not.toBeNull();
        expect(syncsAfter(webview, syncsBefore)).toEqual([]);
        expect(webview.host.text).toBe(unreadable);

        webview.host.peerWrite(validText);
        await vi.waitFor(() => expect(banner()).toBeNull(), SYNC_WAIT);
        expect(isLocked(webview)).toBe(false);
    });

    // The rejected text never reached bpmn-js, so the switch carries the kept diagram over.
    it("keeps the diagram, read-only, across a mode switch after a text without a diagram (b)", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        await writeUnreadable(webview, withoutDiagram(webview.host.text));
        const unreadable = webview.host.text;
        await vi.waitFor(() => expect(banner()).not.toBeNull(), BANNER_WAIT);

        await selectMode("view");
        await selectMode("implement");

        expect(switchFailures(webview)).toBe(0);
        expect(
            document.querySelector('#js-canvas [data-element-id="Task_CheckOrder"]'),
        ).not.toBeNull();
        expect(isLocked(webview)).toBe(true);
        expect(webview.host.syncs).toEqual([]);
        expect(webview.host.text).toBe(unreadable);
        expect(banner()).not.toBeNull();

        webview.host.peerWrite(C7_ORDER_PROCESS_XML);
        await vi.waitFor(() => expect(banner()).toBeNull(), SYNC_WAIT);
        expect(isLocked(webview)).toBe(false);
    });

    it("keeps the mode tabs closed and the canvas read-only on a page whose first text was unreadable, until a readable text arrives", async () => {
        webview = await WebviewUnderTest.boot(bootstrap, {
            xml: withoutDiagram(C7_ORDER_PROCESS_XML),
            drawsNothing: true,
        });
        const unreadable = webview.host.text;
        await vi.waitFor(() => expect(banner()).not.toBeNull(), BANNER_WAIT);
        expect(panelHost()?.getAttribute("aria-busy")).toBe("true");

        await userEvent.click(document.querySelector<HTMLElement>('[data-mode="view"]')!);

        expect(isLocked(webview)).toBe(true);
        expect(webview.host.syncs).toEqual([]);
        expect(webview.host.text).toBe(unreadable);

        webview.host.peerWrite(C7_ORDER_PROCESS_XML);
        await vi.waitFor(() => {
            expect(banner()).toBeNull();
            expect(panelHost()?.getAttribute("aria-busy")).toBe("false");
        }, SURFACE_WAIT);
        expect(isLocked(webview)).toBe(false);
        expect(panelHost()?.getAttribute("data-surface-mode")).toBe("implement");
        expect(switchFailures(webview)).toBe(0);
    });
});

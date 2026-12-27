import { SyncDocumentCommand } from "@miragon/bpmn-modeler-shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import { EmulatedExtensionHost } from "./emulatedExtensionHost";
import { NOTICE_DELAY_MS, NOTICE_REOPEN_AFTER_MS } from "./noticeFold";
import { renameElement } from "./peerEdits";

const OPENED = C7_ORDER_PROCESS_XML;
const renamed = (name: string) => renameElement(OPENED, "Task_CheckOrder", name);

/** A sync made on the opened text that clashes with the peer's rename of the same element. */
function clashingSync(host: EmulatedExtensionHost, name: string): void {
    host.postMessage(new SyncDocumentCommand(renamed(name), 0, OPENED));
    vi.advanceTimersByTime(0);
}

describe("the emulated host's notices of dropped edits", () => {
    let host: EmulatedExtensionHost;

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
        host = new EmulatedExtensionHost(OPENED);
        host.peerWrite(renamed("peer"));
        vi.runAllTimers();
    });

    afterEach(() => {
        host.close();
        vi.useRealTimers();
    });

    it("shows one notice a second after a burst of drops, and covers later drops while it is open", () => {
        clashingSync(host, "ours 1");
        clashingSync(host, "ours 2");

        expect(host.notices).toEqual([]);
        vi.advanceTimersByTime(NOTICE_DELAY_MS);
        expect(host.notices).toHaveLength(1);
        expect(host.notices[0].losses.map((loss) => loss.via)).toEqual(["hostDrop", "hostDrop"]);

        clashingSync(host, "ours 3");
        vi.advanceTimersByTime(NOTICE_REOPEN_AFTER_MS);
        clashingSync(host, "ours 4");

        expect(host.droppedWrites.map((write) => write.admission)).toEqual([
            "openWindow",
            "joinWindow",
            "coveredByOpenNotice",
            "openWindow",
        ]);
    });

    it("reports only the part of a write that clashed, and shows the page the rest merged", () => {
        const both = renameElement(renamed("ours"), "StartEvent_OrderReceived", "Order in");
        host.postMessage(new SyncDocumentCommand(both, 0, OPENED));
        vi.runAllTimers();

        expect(host.syncs.map((sync) => sync.outcome)).toEqual(["merged"]);
        expect(host.text).toBe(
            renameElement(renamed("peer"), "StartEvent_OrderReceived", "Order in"),
        );
        expect(host.droppedWrites).toMatchObject([
            { reason: "sameLines", content: renamed("ours"), admission: "openWindow" },
        ]);
        expect(host.notices).toHaveLength(1);
    });

    it("reports no drop whose text the document already holds", () => {
        host.postMessage(new SyncDocumentCommand(renamed("peer"), 0));
        vi.runAllTimers();

        expect(host.droppedWrites.map((write) => write.admission)).toEqual(["documentHolds"]);
        expect(host.notices).toEqual([]);
    });

    it("delivers no page message while page writes are held, then each in order", () => {
        const release = host.holdPageWrites();
        host.postMessage(new SyncDocumentCommand(renamed("ours"), 1));
        vi.runAllTimers();

        expect(host.syncs).toEqual([]);
        expect(host.hasMessagesInFlight()).toBe(true);
        release();
        vi.runAllTimers();
        expect(host.syncs.map((sync) => sync.outcome)).toEqual(["accepted"]);
        expect(host.hasMessagesInFlight()).toBe(false);
    });

    it("records each text the page sent, dropped or not", () => {
        clashingSync(host, "ours");
        host.postMessage(new SyncDocumentCommand(renamed("peer"), 1));
        vi.runAllTimers();

        expect(host.pageWrites.map(({ via, outcome, content }) => [via, outcome, content])).toEqual(
            [
                ["sync", "dropped", renamed("ours")],
                ["sync", "accepted", renamed("peer")],
            ],
        );
    });

    it("names no sync and answers none when it drops crossing edits", () => {
        const dropping = new EmulatedExtensionHost(OPENED, { crossingEdits: "drop" });
        const pushes: unknown[] = [];
        const listener = ({ data }: MessageEvent) => pushes.push(data.settledSync);
        window.addEventListener("message", listener);

        dropping.peerWrite(renamed("peer"));
        dropping.postMessage(new SyncDocumentCommand(renamed("ours"), 0, OPENED, "page:1"));
        vi.runAllTimers();
        window.removeEventListener("message", listener);

        expect(pushes).toEqual([undefined]);
    });

    it("answers a sync that crossed a change with the document and its id, also where it wrote nothing", () => {
        const pushes: { content: string; settledSync: unknown }[] = [];
        const listener = ({ data: { content, settledSync } }: MessageEvent) =>
            pushes.push({ content, settledSync });
        window.addEventListener("message", listener);
        const sync = (content: string, revision: number, id: string) => {
            host.postMessage(new SyncDocumentCommand(content, revision, OPENED, id));
            vi.runAllTimers();
        };

        sync(renamed("ours"), 0, "page:1");
        sync(renamed("ours"), 1, "page:2");
        host.peerWrite(renamed("later"));
        vi.runAllTimers();
        window.removeEventListener("message", listener);

        expect(pushes).toEqual([
            { content: renamed("peer"), settledSync: "page:1" },
            { content: renamed("later"), settledSync: "page:2" },
        ]);
    });

    it("delivers no push to the page while pushes are held", () => {
        const pushes: unknown[] = [];
        const listener = (event: MessageEvent) => pushes.push(event.data);
        window.addEventListener("message", listener);
        const release = host.holdPushes();
        host.peerWrite(renamed("later"));
        vi.runAllTimers();

        expect(pushes).toEqual([]);
        release();
        vi.runAllTimers();
        window.removeEventListener("message", listener);
        expect(pushes).toHaveLength(1);
    });
});

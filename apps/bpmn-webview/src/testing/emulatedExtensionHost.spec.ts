import { SyncDocumentCommand } from "@miragon/bpmn-modeler-shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import { APPLIED_THROUGH_SYNC_FIELD, EmulatedExtensionHost } from "./emulatedExtensionHost";

const renamed = (text: string, from: string, to: string) =>
    text.replace(`name="${from}"`, `name="${to}"`);

const OURS = renamed(C7_ORDER_PROCESS_XML, "Check order", "Check order [L]");
const OURS_AGAIN = renamed(OURS, "Order shipped", "Order shipped [L]");
const THEIRS = renamed(C7_ORDER_PROCESS_XML, "Ship order", "Ship order [P]");

describe("the emulated host's applied-through sequence", () => {
    let host: EmulatedExtensionHost | undefined;
    const pushed: unknown[] = [];
    const recordPush = (event: MessageEvent) => {
        const data = event.data as Record<string, unknown>;
        if (data?.type === "BpmnFileQuery") pushed.push(data[APPLIED_THROUGH_SYNC_FIELD]);
    };

    afterEach(() => {
        host?.close();
        pushed.length = 0;
        window.removeEventListener("message", recordPush);
    });

    /** `baseContent`: the page sends the text it imported with its first sync after that import. */
    async function sync(
        content: string,
        documentRevision: number,
        baseContent?: string,
    ): Promise<void> {
        const handled = host?.syncs.length ?? 0;
        host?.postMessage(new SyncDocumentCommand(content, documentRevision, baseContent));
        await vi.waitFor(() => expect(host?.syncs).toHaveLength(handled + 1));
    }

    it("names in each push the last page sync the document held, leaving a dropped one out", async () => {
        host = new EmulatedExtensionHost(C7_ORDER_PROCESS_XML, { crossingEdits: "drop" });
        window.addEventListener("message", recordPush);

        await sync(OURS, 0, C7_ORDER_PROCESS_XML);
        host.peerWrite(THEIRS);
        await sync(OURS_AGAIN, 0);
        host.peerWrite(renamed(THEIRS, "Order received", "Order received [P]"));

        expect(host.syncs.map(({ sequence, outcome }) => [sequence, outcome])).toEqual([
            [1, "accepted"],
            [2, "dropped"],
        ]);
        expect(host.pushes.map((push) => push.appliedThroughSync)).toEqual([1, 1]);
        await vi.waitFor(() => expect(pushed).toEqual([1, 1]));
    });

    it("counts a merged sync in the push of its merged text", async () => {
        host = new EmulatedExtensionHost(C7_ORDER_PROCESS_XML);

        host.peerWrite(THEIRS);
        await sync(OURS, 0, C7_ORDER_PROCESS_XML);

        expect(host.syncs.map(({ outcome }) => outcome)).toEqual(["merged"]);
        expect(
            host.pushes.map(({ revision, appliedThroughSync }) => [revision, appliedThroughSync]),
        ).toEqual([
            [1, 0],
            [2, 1],
        ]);
    });

    describe("with the verdict first (line merge first, replay on refusal)", () => {
        const pushedTexts: string[] = [];
        const recordText = (event: MessageEvent) => {
            const data = event.data as Record<string, unknown>;
            if (data?.type === "BpmnFileQuery") pushedTexts.push(String(data.content));
        };

        afterEach(() => {
            pushedTexts.length = 0;
            window.removeEventListener("message", recordText);
        });

        it("holds the peer's text while a page sync is on its way and pushes the merged text instead", async () => {
            host = new EmulatedExtensionHost(C7_ORDER_PROCESS_XML);
            host.answerSyncsBeforePushing(true);
            window.addEventListener("message", recordText);

            host.postMessage(new SyncDocumentCommand(OURS, 0, C7_ORDER_PROCESS_XML));
            host.peerWrite(THEIRS);
            expect(host.hasMessagesInFlight()).toBe(true);
            await vi.waitFor(() => expect(host?.hasMessagesInFlight()).toBe(false));

            expect(host.syncs.map(({ outcome }) => outcome)).toEqual(["merged"]);
            expect(host.pushes.map((push) => push.appliedThroughSync)).toEqual([1]);
            expect(pushedTexts).toEqual([host.text]);
            expect(host.text).toContain("Check order [L]");
            expect(host.text).toContain("Ship order [P]");
        });

        it("pushes the peer's text once the host refused the crossed sync", async () => {
            host = new EmulatedExtensionHost(C7_ORDER_PROCESS_XML, { crossingEdits: "drop" });
            host.answerSyncsBeforePushing(true);
            window.addEventListener("message", recordText);

            host.postMessage(new SyncDocumentCommand(OURS, 0, C7_ORDER_PROCESS_XML));
            host.peerWrite(THEIRS);
            await vi.waitFor(() => expect(host?.hasMessagesInFlight()).toBe(false));

            expect(host.syncs.map(({ outcome }) => outcome)).toEqual(["dropped"]);
            expect(host.pushes.map((push) => push.appliedThroughSync)).toEqual([0]);
            expect(pushedTexts).toEqual([THEIRS]);
        });
    });
});

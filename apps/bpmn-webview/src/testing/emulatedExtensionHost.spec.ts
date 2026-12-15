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

    async function sync(content: string, documentRevision: number): Promise<void> {
        const handled = host?.syncs.length ?? 0;
        host?.postMessage(new SyncDocumentCommand(content, documentRevision));
        await vi.waitFor(() => expect(host?.syncs).toHaveLength(handled + 1));
    }

    it("names in each push the last page sync the document held, leaving a dropped one out", async () => {
        host = new EmulatedExtensionHost(C7_ORDER_PROCESS_XML, { crossingEdits: "drop" });
        window.addEventListener("message", recordPush);

        await sync(OURS, 0);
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
        await sync(OURS, 0);

        expect(host.syncs.map(({ outcome }) => outcome)).toEqual(["merged"]);
        expect(
            host.pushes.map(({ revision, appliedThroughSync }) => [revision, appliedThroughSync]),
        ).toEqual([
            [1, 0],
            [2, 1],
        ]);
    });
});

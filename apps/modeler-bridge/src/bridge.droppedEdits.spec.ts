import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
    hostNotification,
    hostReply,
    registerParams,
    waitForFrame,
} from "./__fixtures__/bridgeHarness";
import { createBridge } from "./composition/bridge";

const OPENED = '<definitions id="opened"/>';
const EDITED = '<definitions id="edited"/>';
const OUTSIDE = '<definitions id="outside"/>';

interface Frame {
    readonly id?: number;
    readonly method?: string;
    readonly params?: {
        readonly expectedDocumentRevision?: number;
        readonly tone?: string;
        readonly message?: string;
        readonly labels?: readonly string[];
    };
}

const roots: string[] = [];

afterEach(async () => {
    await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

async function openOrder(opened = OPENED) {
    const root = await fs.mkdtemp(join(tmpdir(), "bridge-dropped-edits-"));
    roots.push(root);
    const frames: Frame[] = [];
    const { rpc } = createBridge((line) => frames.push(JSON.parse(line)));
    const editorId = `file://${join(root, "order.bpmn")}`;
    await rpc.handleLine(
        hostNotification(
            "session/register",
            registerParams(editorId, root, editorId.slice(7), opened),
        ),
    );
    const pagePosts = (message: object) =>
        rpc.handleLine(hostNotification("webview/message", { editorId, message }));
    return { rpc, frames, pagePosts, editorId };
}

const isNotice = (frame: Frame) => frame.method === "actionNotice/show";

describe("the bridge's notice for an edit that did not reach the document", () => {
    it("asks IntelliJ to show a warning with Show Log for an export the page marks failed", async () => {
        const { frames, pagePosts } = await openOrder();

        await pagePosts({
            type: "LogErrorCommand",
            log: "Failed to sync diagram changes: boom",
            documentSyncFailed: true,
        });
        const notice = await waitForFrame(frames, isNotice, { timeoutMs: 5000 });

        expect(notice.params).toEqual({
            tone: "warning",
            message:
                "Your last edit in order.bpmn could not be written to the file: the editor could not export it.",
            labels: ["Show Log"],
        });
    });

    it.each([
        {
            refusal: "for a session it no longer has",
            reply: { changed: false, accepted: false },
            message: "Your last edit in order.bpmn could not be written to the file.",
        },
        {
            // IntelliJ counts an outside change before the core hears of it.
            refusal: "because the document changed since the write's revision",
            reply: { changed: false, accepted: false, staleRevision: true },
            message:
                "Your last edit in order.bpmn was discarded: the file changed at the same time, and the editor now shows the file's content.",
        },
    ])(
        "asks IntelliJ to show a warning for a write it refuses $refusal",
        async ({ reply, message }) => {
            const { rpc, frames, pagePosts } = await openOrder();

            await pagePosts({ type: "SyncDocumentCommand", content: EDITED, documentRevision: 0 });
            const write = await waitForFrame(frames, (frame) => frame.method === "document/write");
            expect(write.params?.expectedDocumentRevision).toBe(0);
            await rpc.handleLine(hostReply(write.id, reply));
            const notice = await waitForFrame(frames, isNotice, { timeoutMs: 5000 });

            expect(notice.params).toEqual({ tone: "warning", message, labels: ["Show Log"] });
        },
    );

    it("warns of no lost edit for a stale write whose content IntelliJ's Document held at its revision", async () => {
        const { rpc, frames, pagePosts } = await openOrder();

        // A save wrote the page's export, then a save action changed the Document.
        await pagePosts({ type: "SyncDocumentCommand", content: EDITED, documentRevision: 0 });
        const write = await waitForFrame(frames, (frame) => frame.method === "document/write");
        await rpc.handleLine(
            hostReply(write.id, {
                changed: false,
                accepted: false,
                staleRevision: true,
                documentHeldContent: true,
            }),
        );
        await new Promise((resolve) => setTimeout(resolve, 50));
        await pagePosts({
            type: "LogErrorCommand",
            log: "Failed to sync diagram changes: boom",
            documentSyncFailed: true,
        });
        const notice = await waitForFrame(frames, isNotice, { timeoutMs: 5000 });

        expect(notice.params?.message).toBe(
            "Your last edit in order.bpmn could not be written to the file: the editor could not export it.",
        );
    });

    it("asks IntelliJ to show a warning naming the element for a label the page lost", async () => {
        const { frames, pagePosts } = await openOrder();

        await pagePosts({
            type: "LogWarningCommand",
            message:
                'Dropped "Ship it" typed into the label of Task_1: the re-imported diagram changed that label',
            lostEdit: {
                edit: "labelEdit",
                reason: "outsideChange",
                elementId: "Task_1",
                elementName: "Check order",
                text: "Ship it",
            },
        });
        const notice = await waitForFrame(frames, isNotice, { timeoutMs: 5000 });

        expect(notice.params).toEqual({
            tone: "warning",
            message:
                'Your label "Ship it" for "Check order" in order.bpmn was discarded: the file changed at the same time, and the editor now shows the file\'s content.',
            labels: ["Show Log"],
        });
    });

    it("asks IntelliJ to show a warning for an edit the read-only canvas refused", async () => {
        const { frames, pagePosts } = await openOrder();

        await pagePosts({
            type: "LogWarningCommand",
            message:
                "Refused an edit: the document cannot be read, and the diagram is read-only until it can",
            lostEdit: {
                edit: "refusedEdit",
                reason: "documentUnreadable",
                elementId: "Task_1",
                elementName: "Ship order",
            },
        });
        const notice = await waitForFrame(frames, isNotice, { timeoutMs: 5000 });

        expect(notice.params).toEqual({
            tone: "warning",
            message:
                'An edit of "Ship order" in order.bpmn was not applied: the editor cannot read the file\'s current content, so the diagram is read-only until it can.',
            labels: ["Show Log"],
        });
    });

    it("asks IntelliJ to open its log when the user picks Show Log", async () => {
        const { rpc, frames, pagePosts } = await openOrder();

        await pagePosts({
            type: "LogErrorCommand",
            log: "Failed to sync diagram changes: boom",
            documentSyncFailed: true,
        });
        const notice = await waitForFrame(frames, isNotice, { timeoutMs: 5000 });
        await rpc.handleLine(hostReply(notice.id, { chosen: 0 }));

        await waitForFrame(frames, (frame) => frame.method === "notifier/openConsole");
    });
});

describe("a page sync IntelliJ forwards behind its Document", () => {
    it("warns without a write for a sync made before an outside change the bridge knows", async () => {
        const { rpc, frames, pagePosts, editorId } = await openOrder();

        await rpc.handleLine(
            hostNotification("document/didChange", {
                editorId,
                content: OUTSIDE,
                documentRevision: 1,
            }),
        );
        await pagePosts({ type: "SyncDocumentCommand", content: EDITED, documentRevision: 0 });
        const notice = await waitForFrame(frames, isNotice, { timeoutMs: 5000 });

        expect(notice.params).toEqual({
            tone: "warning",
            message:
                "Your last edit in order.bpmn was discarded: the file changed at the same time, and the editor now shows the file's content.",
            labels: ["Show Log"],
        });
        expect(frames.some((frame) => frame.method === "document/write")).toBe(false);
    });

    // IntelliJ's revisions are only approximate, so the core merges nothing even with the base.
    it("drops without a merge a sync of another element than the outside change, though the page sends its base", async () => {
        const diagram = [
            '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="D">',
            '  <bpmn:process id="P">',
            '    <bpmn:task id="Task_A" name="Check order" />',
            '    <bpmn:task id="Task_B" name="Ship order" />',
            "  </bpmn:process>",
            "</bpmn:definitions>",
            "",
        ].join("\n");
        const { rpc, frames, pagePosts, editorId } = await openOrder(diagram);
        await pagePosts({ type: "GetBpmnFileCommand" });
        await waitForFrame(frames, (frame) => frame.method === "editor/postMessage");

        await rpc.handleLine(
            hostNotification("document/didChange", {
                editorId,
                content: diagram.replace('"Ship order"', '"Post order"'),
                documentRevision: 1,
            }),
        );
        await pagePosts({
            type: "SyncDocumentCommand",
            content: diagram.replace('"Check order"', '"Verify order"'),
            documentRevision: 0,
            baseContent: diagram,
        });
        const notice = await waitForFrame(frames, isNotice, { timeoutMs: 5000 });

        expect(notice.params?.message).toBe(
            "Your last edit in order.bpmn was discarded: the file changed at the same time, and the editor now shows the file's content.",
        );
        expect(frames.some((frame) => frame.method === "document/write")).toBe(false);
    });
});

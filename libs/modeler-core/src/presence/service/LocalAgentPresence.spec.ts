import { PeerPresenceQuery } from "@miragon/bpmn-modeler-shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EditorSessionLifecycle } from "../../editorSession/service/EditorSessionLifecycle";
import { WebviewMessageRouter } from "../../editorSession/service/WebviewMessageRouter";
import { createTestHost, TestHost } from "../../testing/createTestHost";
import { FakeEditorHandle } from "../../testing/FakeEditorHandle";
import { InMemoryAgentRecords } from "../../testing/InMemoryAgentRecords";
import { LocalAgentPresence } from "./LocalAgentPresence";

const ORDER = "/work/shop/order.bpmn";
const INVOICE = "/work/shop/invoice.bpmn";
const CLAUDE = "agent-claude-00000";
const CODEX = "agent-codex-000000";

describe("LocalAgentPresence", () => {
    let host: TestHost;
    let source: InMemoryAgentRecords;
    let presence: LocalAgentPresence;

    beforeEach(() => {
        vi.useFakeTimers({ now: Date.parse("2026-12-27T10:00:00.000Z") });
        host = createTestHost();
        source = new InMemoryAgentRecords();
        presence = new LocalAgentPresence(host.store, source, host.notifier);
    });

    afterEach(() => {
        presence.dispose();
        vi.useRealTimers();
    });

    /** An agent edits or renews its entry. */
    function agentWorksOn(
        id: string,
        path: string,
        selection: string[],
        { root = "/work/shop", forMs = 30_000 }: { root?: string; forMs?: number } = {},
    ): void {
        source.writeFile(
            `${id}.json`,
            JSON.stringify({
                version: 1,
                id,
                user: { name: id, color: "#92610a", colorSlot: 0, kind: "agent" },
                files: [
                    {
                        root,
                        path: path.slice(root.length + 1),
                        selection,
                        expiresAt: new Date(Date.now() + forMs).toISOString(),
                    },
                ],
            }),
        );
    }

    /** Opens the file; its page has not asked for the document yet. */
    async function openLoading(path: string): Promise<FakeEditorHandle> {
        return host.openSession(path, [presence]);
    }

    async function open(path: string): Promise<FakeEditorHandle> {
        const editor = await openLoading(path);
        presence.pageAsked(editor.id);
        await vi.advanceTimersByTimeAsync(0);
        return editor;
    }

    const snapshots = (editor: FakeEditorHandle): string[] =>
        editor
            .postedOfType<PeerPresenceQuery>("PeerPresenceQuery")
            .map(({ peers }) =>
                peers
                    .map(({ user, canvas }) => `${user.name} on ${canvas?.selection.join("+")}`)
                    .join(", "),
            );

    it("answers a page that asks for its document, also when nobody is there", async () => {
        const editor = await open(ORDER);

        expect(snapshots(editor)).toEqual([""]);
    });

    it("shows an agent within a second, and each change once", async () => {
        const editor = await open(ORDER);

        agentWorksOn(CLAUDE, ORDER, ["Task_1"]);
        await vi.advanceTimersByTimeAsync(1_000);
        agentWorksOn(CLAUDE, ORDER, ["Task_1"], { forMs: 60_000 });
        await vi.advanceTimersByTimeAsync(1_000);
        agentWorksOn(CLAUDE, ORDER, ["Task_2"]);
        await vi.advanceTimersByTimeAsync(1_000);

        expect(snapshots(editor)).toEqual(["", `${CLAUDE} on Task_1`, `${CLAUDE} on Task_2`]);
    });

    it("shows an agent that is already there as soon as the first read ends", async () => {
        agentWorksOn(CLAUDE, ORDER, ["Task_1"]);

        const editor = await open(ORDER);

        expect(snapshots(editor).at(-1)).toBe(`${CLAUDE} on Task_1`);
    });

    it("shows two agents on one file as two peers, and each editor its own", async () => {
        agentWorksOn(CLAUDE, ORDER, ["Task_1"]);
        agentWorksOn(CODEX, ORDER, ["Task_2"]);
        const order = await open(ORDER);
        const invoice = await open(INVOICE);
        await vi.advanceTimersByTimeAsync(1_000);

        expect(snapshots(order).at(-1)).toBe(`${CLAUDE} on Task_1, ${CODEX} on Task_2`);
        expect(snapshots(invoice)).toEqual([""]);
    });

    it("takes an agent away when its record is gone", async () => {
        agentWorksOn(CLAUDE, ORDER, ["Task_1"]);
        const editor = await open(ORDER);
        await vi.advanceTimersByTimeAsync(1_000);

        source.removeFile(`${CLAUDE}.json`);
        await vi.advanceTimersByTimeAsync(1_000);

        expect(snapshots(editor).slice(-2)).toEqual([`${CLAUDE} on Task_1`, ""]);
    });

    it("takes an expired agent away although the disk no longer answers", async () => {
        agentWorksOn(CLAUDE, ORDER, ["Task_1"], { forMs: 5_000 });
        const editor = await open(ORDER);
        await vi.advanceTimersByTimeAsync(1_000);

        source.stuck = new Promise(() => undefined);
        await vi.advanceTimersByTimeAsync(5_000);

        expect(snapshots(editor).slice(-2)).toEqual([`${CLAUDE} on Task_1`, ""]);
    });

    it("sends a page nothing before it asked for its document", async () => {
        agentWorksOn(CLAUDE, ORDER, ["Task_1"]);
        const editor = await openLoading(ORDER);
        await vi.advanceTimersByTimeAsync(2_000);
        expect(snapshots(editor)).toEqual([]);

        presence.pageAsked(editor.id);

        expect(snapshots(editor)).toEqual([`${CLAUDE} on Task_1`]);
    });

    it("answers a page that asked before the session reached this participant", async () => {
        const editor = await host.openSession(ORDER, [
            { onResolve: ({ editorId }) => presence.pageAsked(editorId) },
            presence,
        ]);
        await vi.advanceTimersByTimeAsync(0);

        expect(snapshots(editor)).toEqual([""]);
    });

    it("tells a page that boots again who is there now", async () => {
        agentWorksOn(CLAUDE, ORDER, ["Task_1"]);
        const editor = await open(ORDER);
        await vi.advanceTimersByTimeAsync(1_000);

        host.store.reload(editor.id);
        host.store.pageAskedForDocument(editor.id);
        presence.pageAsked(editor.id);

        expect(snapshots(editor).slice(-2)).toEqual([`${CLAUDE} on Task_1`, `${CLAUDE} on Task_1`]);
    });

    it("follows a link to the file the agent names", async () => {
        source.links.set("/home/kim/shop/order.bpmn", ORDER);
        agentWorksOn(CLAUDE, ORDER, ["Task_1"]);
        const editor = await open("/home/kim/shop/order.bpmn");
        await vi.advanceTimersByTimeAsync(1_000);

        expect(snapshots(editor).at(-1)).toBe(`${CLAUDE} on Task_1`);
    });

    it("keeps an agent while a save replaces the file", async () => {
        agentWorksOn(CLAUDE, ORDER, ["Task_1"]);
        const editor = await open(ORDER);
        await vi.advanceTimersByTimeAsync(1_000);
        const before = snapshots(editor);

        source.missing.add(ORDER);
        await vi.advanceTimersByTimeAsync(2_000);

        expect(snapshots(editor)).toEqual(before);
    });

    it("shows nobody on an old revision of the file, and reads nothing for it", async () => {
        agentWorksOn(CLAUDE, ORDER, ["Task_1"]);
        const revision = new FakeEditorHandle(ORDER, { scheme: "git" });
        host.store.register(revision);
        await new EditorSessionLifecycle(host.store, host.notifier, new WebviewMessageRouter(), [
            presence,
        ]).open(revision.id);
        presence.pageAsked(revision.id);
        await vi.advanceTimersByTimeAsync(2_000);

        expect(snapshots(revision)).toEqual([]);
        expect(source.rounds).toBe(0);
    });

    it("reads only while an editor is shown, once for all of them", async () => {
        const order = await open(ORDER);
        const invoice = await open(INVOICE);
        source.rounds = 0;
        await vi.advanceTimersByTimeAsync(5_000);
        expect(source.rounds).toBe(10);

        order.hidePage({ keep: true });
        invoice.hidePage({ keep: true });
        await vi.advanceTimersByTimeAsync(500);
        source.rounds = 0;
        await vi.advanceTimersByTimeAsync(5_000);
        expect(source.rounds).toBe(0);
        expect(vi.getTimerCount()).toBe(0);

        order.showPage();
        await vi.advanceTimersByTimeAsync(0);
        expect(source.rounds).toBe(1);
    });

    it("brings a page up to date once it is shown again", async () => {
        agentWorksOn(CLAUDE, ORDER, ["Task_1"], { forMs: 5_000 });
        const editor = await open(ORDER);
        await vi.advanceTimersByTimeAsync(1_000);

        editor.hidePage({ keep: true });
        await vi.advanceTimersByTimeAsync(10_000);
        expect(snapshots(editor).at(-1)).toBe(`${CLAUDE} on Task_1`);
        editor.showPage();

        expect(snapshots(editor).at(-1)).toBe("");
    });

    it("stops reading once the last editor closed", async () => {
        const editor = await open(ORDER);

        editor.dispose();

        expect(vi.getTimerCount()).toBe(0);
    });

    it("asks the disk nothing more about a file whose editor closed", async () => {
        const order = await open(ORDER);
        await open(INVOICE);
        order.dispose();
        const realPath = vi.spyOn(source, "realPath");

        await vi.advanceTimersByTimeAsync(1_000);

        expect(realPath).toHaveBeenCalledWith(INVOICE);
        expect(realPath).not.toHaveBeenCalledWith(ORDER);
    });

    it("stops reading once it is disposed", async () => {
        await open(ORDER);

        presence.dispose();

        expect(vi.getTimerCount()).toBe(0);
    });

    it("starts no second read while the disk hangs, and stops once it answers a closed editor", async () => {
        let answer: () => void = () => undefined;
        source.stuck = new Promise((resolve) => (answer = resolve));
        const order = await open(ORDER);
        const invoice = await open(INVOICE);
        await vi.advanceTimersByTimeAsync(5_000);
        expect(source.rounds).toBe(1);

        order.dispose();
        invoice.dispose();
        answer();
        await vi.advanceTimersByTimeAsync(1_000);

        expect(source.rounds).toBe(1);
        expect(vi.getTimerCount()).toBe(0);
    });

    it("goes on for a file that was closed and opened again", async () => {
        await open(ORDER);
        const reopened = await open(ORDER);
        agentWorksOn(CLAUDE, ORDER, ["Task_1"]);
        await vi.advanceTimersByTimeAsync(1_000);

        expect(snapshots(reopened)).toEqual(["", `${CLAUDE} on Task_1`]);
    });

    it("ignores a page whose editor closed meanwhile", async () => {
        const editor = await open(ORDER);
        editor.dispose();

        expect(() => presence.pageAsked(editor.id)).not.toThrow();
    });

    it("sends a snapshot again that did not arrive, and logs a lasting failure once", async () => {
        const editor = await openLoading(ORDER);
        const post = vi.spyOn(editor, "postMessage").mockRejectedValue(new Error("no webview"));
        presence.pageAsked(editor.id);
        await vi.advanceTimersByTimeAsync(3_000);
        expect(host.notifier.logged("error")).toHaveLength(1);

        post.mockRestore();
        await vi.advanceTimersByTimeAsync(1_000);
        expect(snapshots(editor)).toEqual([""]);

        vi.spyOn(editor, "postMessage").mockRejectedValue(new Error("no webview"));
        agentWorksOn(CLAUDE, ORDER, ["Task_1"]);
        await vi.advanceTimersByTimeAsync(3_000);
        expect(host.notifier.logged("error")).toHaveLength(2);
    });

    it("sends a snapshot again that the host dropped", async () => {
        const editor = await openLoading(ORDER);
        const post = vi.spyOn(editor, "postMessage").mockResolvedValueOnce(false);
        presence.pageAsked(editor.id);
        await vi.advanceTimersByTimeAsync(1_000);

        expect(post).toHaveBeenCalledTimes(2);
        expect(snapshots(editor)).toEqual([""]);
    });

    it("logs the folder once, and again when it appears", async () => {
        await open(ORDER);
        await vi.advanceTimersByTimeAsync(2_000);
        source.createFolder();
        await vi.advanceTimersByTimeAsync(2_000);

        expect(host.notifier.logged("info")).toEqual([
            "Local agents are read from /state/agents, which does not exist yet.",
            "Local agents are read from /state/agents.",
        ]);
    });

    it("says so when there is no folder to read from", async () => {
        const homeless = Object.assign(new InMemoryAgentRecords(), {
            system: { platform: "linux", env: {}, home: "" },
        });
        presence = new LocalAgentPresence(host.store, homeless, host.notifier);
        const editor = await open(ORDER);

        expect(snapshots(editor)).toEqual([""]);
        expect(homeless.rounds).toBe(0);
        expect(host.notifier.logged("info")).toEqual([
            "Local agents are not shown: there is no home folder to read them from.",
        ]);
    });

    it("reads no record above the limit", async () => {
        const readText = vi.spyOn(source, "readText");
        source.writeFile("notes.txt", "x");
        agentWorksOn(CLAUDE, ORDER, ["Task_1"]);
        await open(ORDER);

        expect(readText.mock.calls).toEqual([["/state/agents", `${CLAUDE}.json`, 1_000_000]]);
    });
});

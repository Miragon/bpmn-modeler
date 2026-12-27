import { PeerPresenceQuery } from "@miragon/bpmn-modeler-shared";
import type { Peer } from "@miragon/bpmn-modeler-types";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createTestHost, TestHost } from "../../testing/createTestHost";
import { FakeEditorHandle } from "../../testing/FakeEditorHandle";
import { InMemoryRooms } from "../../testing/InMemoryRooms";
import { LiveRoomPresence } from "./LiveRoomPresence";

const ORDER = "/processes/order.bpmn";

const peer = (name: string, ...selection: string[]): Peer => ({
    clientId: 7,
    user: { name, color: "#0e7490", colorSlot: 1, kind: "human" },
    canvas: { cursor: null, selection },
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("LiveRoomPresence", () => {
    let host: TestHost;
    let rooms: InMemoryRooms;
    let presence: LiveRoomPresence;

    beforeEach(() => {
        host = createTestHost();
        rooms = new InMemoryRooms();
        presence = new LiveRoomPresence(host.store, rooms, host.notifier);
    });

    /** Opens the document; its page has not asked for it yet. */
    async function openLoading(scheme = "designiq"): Promise<FakeEditorHandle> {
        const editor = await host.openSession(ORDER, [presence], { scheme });
        await settle();
        return editor;
    }

    async function open(scheme?: string): Promise<FakeEditorHandle> {
        const editor = await openLoading(scheme);
        presence.pageAsked(editor.id);
        return editor;
    }

    const snapshots = (editor: FakeEditorHandle): string[] =>
        editor
            .postedOfType<PeerPresenceQuery>("PeerPresenceQuery")
            .map(({ peers }) => peers.map(({ user }) => user.name).join(", "));

    describe("the others in the room", () => {
        it("reach the page once it asked for its document, then on each change", async () => {
            const order = await openLoading();
            rooms.setPeers(order.id, [peer("Ada", "Task_1")]);
            expect(snapshots(order)).toEqual([]);

            presence.pageAsked(order.id);
            rooms.setPeers(order.id, [peer("Ada", "Task_1"), peer("Bo")]);
            rooms.setPeers(order.id, []);

            expect(snapshots(order)).toEqual(["Ada", "Ada, Bo", ""]);
        });

        it("wait for a hidden page, which gets the newest once it is shown", async () => {
            const order = await open();
            order.hidePage({ keep: true });
            rooms.setPeers(order.id, [peer("Ada")]);
            rooms.setPeers(order.id, [peer("Bo")]);
            expect(snapshots(order)).toEqual([""]);

            order.showPage();

            expect(snapshots(order)).toEqual(["", "Bo"]);
        });

        it("reach a page that boots again", async () => {
            const order = await open();
            rooms.setPeers(order.id, [peer("Ada")]);

            host.store.reload(order.id);
            host.store.pageAskedForDocument(order.id);
            presence.pageAsked(order.id);

            expect(snapshots(order)).toEqual(["", "Ada", "Ada"]);
        });

        it("reach a page that asked before the session reached this participant", async () => {
            const order = await host.openSession(
                ORDER,
                [{ onResolve: ({ editorId }) => presence.pageAsked(editorId) }, presence],
                { scheme: "designiq" },
            );
            rooms.setPeers(order.id, [peer("Ada")]);
            await settle();

            expect(snapshots(order).at(-1)).toBe("Ada");
        });

        it("come again with the next change when a snapshot did not arrive", async () => {
            const order = await openLoading();
            vi.spyOn(order, "postMessage").mockRejectedValueOnce(new Error("no webview"));
            presence.pageAsked(order.id);
            await settle();
            expect(host.notifier.logged("error")).toHaveLength(1);

            order.showPage();

            expect(snapshots(order)).toEqual([""]);
        });
    });

    describe("the own selection", () => {
        it("shows in the room, an empty one included", async () => {
            const order = await open();
            expect(rooms.selectionsIn(order.id)).toEqual([[]]);

            presence.selectionChanged(order.id, ["Task_1"]);
            expect(rooms.selectionsIn(order.id)).toEqual([["Task_1"]]);
            presence.selectionChanged(order.id, []);
            expect(rooms.selectionsIn(order.id)).toEqual([[]]);
        });

        it.each([{ keep: true }, { keep: false }])(
            "is withdrawn while the page is hidden (kept alive: $keep) and comes back with it",
            async ({ keep }) => {
                const order = await open();
                presence.selectionChanged(order.id, ["Task_1"]);

                order.hidePage({ keep });
                expect(rooms.selectionsIn(order.id)).toEqual([]);
                presence.selectionChanged(order.id, ["Task_2"]);
                expect(rooms.selectionsIn(order.id)).toEqual([]);

                order.showPage();
                expect(rooms.selectionsIn(order.id)).toEqual([["Task_2"]]);
            },
        );

        it("stays while the user works elsewhere with the diagram in view", async () => {
            const order = await open();
            order.becomeActive();
            presence.selectionChanged(order.id, ["Task_1"]);

            order.loseFocus();

            expect(rooms.selectionsIn(order.id)).toEqual([["Task_1"]]);
        });

        it("is empty again when the page boots again", async () => {
            const order = await open();
            presence.selectionChanged(order.id, ["Task_1"]);

            presence.pageAsked(order.id);

            expect(rooms.selectionsIn(order.id)).toEqual([[]]);
        });

        it("made before the room opened shows once it is open", async () => {
            let started: () => void = () => undefined;
            rooms.starting = new Promise((resolve) => (started = resolve));
            const order = await open();
            presence.selectionChanged(order.id, ["Task_1"]);

            started();
            await settle();

            expect(rooms.selectionsIn(order.id)).toEqual([["Task_1"]]);
        });

        it("leaves the room when the editor closes", async () => {
            const order = await open();
            presence.selectionChanged(order.id, ["Task_1"]);

            order.dispose();

            expect(rooms.openSeats).toBe(0);
            expect(() => presence.selectionChanged(order.id, ["Task_2"])).not.toThrow();
        });

        it("leaves the room when the extension stops", async () => {
            await open();

            presence.dispose();

            expect(rooms.openSeats).toBe(0);
        });
    });

    describe("the own pointer", () => {
        const pointers = (editor: FakeEditorHandle) =>
            rooms.canvasesIn(editor.id).map(({ cursor }) => cursor);
        const wanted = (editor: FakeEditorHandle): boolean[] =>
            editor
                .postedOfType<PeerPresenceQuery>("PeerPresenceQuery")
                .map(({ wantsPointer }) => wantsPointer);

        it("shows in the room beside the selection, and goes when it leaves the canvas", async () => {
            const order = await open();
            presence.selectionChanged(order.id, ["Task_1"]);

            presence.pointerMoved(order.id, { x: 10, y: 20 });
            expect(rooms.canvasesIn(order.id)).toEqual([
                { selection: ["Task_1"], cursor: { x: 10, y: 20 } },
            ]);
            presence.selectionChanged(order.id, ["Task_2"]);
            expect(rooms.canvasesIn(order.id)).toEqual([
                { selection: ["Task_2"], cursor: { x: 10, y: 20 } },
            ]);

            presence.pointerMoved(order.id, null);
            expect(rooms.canvasesIn(order.id)).toEqual([{ selection: ["Task_2"], cursor: null }]);
        });

        // When a hidden page hears that the pointer left it is up to the browser.
        it("does not come back with a page that was hidden, unlike the selection", async () => {
            const order = await open();
            presence.selectionChanged(order.id, ["Task_1"]);
            presence.pointerMoved(order.id, { x: 10, y: 20 });

            order.hidePage({ keep: true });
            expect(pointers(order)).toEqual([]);
            order.showPage();

            expect(rooms.canvasesIn(order.id)).toEqual([{ selection: ["Task_1"], cursor: null }]);
        });

        it("stays while the focus comes and goes, which VS Code reports as shown again", async () => {
            const order = await open();
            presence.pointerMoved(order.id, { x: 10, y: 20 });

            order.showPage();

            expect(pointers(order)).toEqual([{ x: 10, y: 20 }]);
        });

        it("is gone when the page boots again", async () => {
            const order = await open();
            presence.pointerMoved(order.id, { x: 10, y: 20 });

            presence.pageAsked(order.id);

            expect(pointers(order)).toEqual([null]);
        });

        it("is asked of the page only while a person is there to see it", async () => {
            const order = await open();
            rooms.setPeers(order.id, [peer("Ada")]);
            rooms.setPeers(order.id, []);

            expect(wanted(order)).toEqual([false, true, false]);
        });

        it("moves nothing for a closed editor", async () => {
            const order = await open();
            order.dispose();

            expect(() => presence.pointerMoved(order.id, { x: 1, y: 1 })).not.toThrow();
        });
    });

    describe("the room", () => {
        it("is never asked for a document of another scheme", async () => {
            const file = await open("file");
            const revision = await open("git");
            presence.selectionChanged(file.id, ["Task_1"]);
            file.hidePage({ keep: true });
            file.showPage();
            await settle();

            expect(rooms.asked).toEqual([]);
            expect(snapshots(file)).toEqual([]);
            expect(snapshots(revision)).toEqual([]);
        });

        it("is looked for again each time the editor is shown, until it is there", async () => {
            rooms.available = false;
            const order = await open();
            expect(snapshots(order)).toEqual([""]);

            order.hidePage({ keep: true });
            await settle();
            expect(rooms.asked).toHaveLength(1);

            rooms.available = true;
            order.showPage();
            await settle();
            rooms.setPeers(order.id, [peer("Ada")]);
            order.hidePage({ keep: true });
            order.showPage();
            await settle();

            expect(rooms.asked).toHaveLength(2);
            expect(snapshots(order)).toEqual(["", "Ada"]);
        });

        it("is asked for once while it still opens", async () => {
            let started: () => void = () => undefined;
            rooms.starting = new Promise((resolve) => (started = resolve));
            const order = await open();
            order.hidePage({ keep: true });
            order.showPage();

            started();
            await settle();

            expect(rooms.asked).toHaveLength(1);
            expect(rooms.openSeats).toBe(1);
        });

        it("does not learn of an editor that was hidden while it opened", async () => {
            let started: () => void = () => undefined;
            rooms.starting = new Promise((resolve) => (started = resolve));
            const order = await open();
            order.hidePage({ keep: true });

            started();
            await settle();

            expect(rooms.selectionsIn(order.id)).toEqual([]);
        });

        it("is left at once when it opens for an editor that closed meanwhile", async () => {
            let started: () => void = () => undefined;
            rooms.starting = new Promise((resolve) => (started = resolve));
            const order = await open();
            order.dispose();

            started();
            await settle();

            expect(rooms.openSeats).toBe(0);
        });

        it("is left at once when it opens after the extension stopped", async () => {
            let started: () => void = () => undefined;
            rooms.starting = new Promise((resolve) => (started = resolve));
            await open();
            presence.dispose();

            started();
            await settle();

            expect(rooms.openSeats).toBe(0);
        });
    });
});

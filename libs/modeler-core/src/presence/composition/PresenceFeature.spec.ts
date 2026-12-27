import {
    EditorPointerMovedCommand,
    EditorSelectionChangedCommand,
    GetBpmnFileCommand,
    PeerPresenceQuery,
} from "@miragon/bpmn-modeler-shared";
import type { Peer, PeerUser } from "@miragon/bpmn-modeler-types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTestHost, type TestHost } from "../../testing/createTestHost";
import type { FakeEditorHandle } from "../../testing/FakeEditorHandle";
import { InMemoryAgentRecords } from "../../testing/InMemoryAgentRecords";
import { InMemoryRooms } from "../../testing/InMemoryRooms";
import { PresenceFeature } from "./PresenceFeature";

const ORDER = "/work/shop/order.bpmn";
const AGENT: PeerUser = { name: "AI", color: "#92610a", colorSlot: 0, kind: "agent" };
const ADA: Peer = {
    clientId: 7,
    user: { name: "Ada", color: "#0e7490", colorSlot: 1, kind: "human" },
    canvas: { cursor: null, selection: ["Task_1"] },
};

describe("PresenceFeature", () => {
    let host: TestHost;
    let rooms: InMemoryRooms;
    let feature: PresenceFeature;

    beforeEach(() => {
        vi.useFakeTimers({ now: Date.parse("2026-12-27T10:00:00.000Z") });
        host = createTestHost();
        rooms = new InMemoryRooms();
        const agentRecords = new InMemoryAgentRecords();
        agentRecords.writeFile(
            "agent-claude-00000.json",
            JSON.stringify({
                version: 1,
                id: "agent-claude-00000",
                user: AGENT,
                files: [
                    {
                        root: "/work/shop",
                        path: "order.bpmn",
                        selection: ["Task_1"],
                        expiresAt: "2026-12-27T10:00:30.000Z",
                    },
                ],
            }),
        );
        const { store, notifier } = host;
        feature = new PresenceFeature({ store, notifier, agentRecords, rooms });
    });

    afterEach(() => {
        feature.dispose();
        vi.useRealTimers();
    });

    /** Opens the document with a page that has booted. */
    async function open(scheme: string): Promise<FakeEditorHandle> {
        const { commandHandlers, participant } = feature.editorContribution;
        const editor = await host.openSession(ORDER, [participant!], { scheme });
        rooms.setPeers(editor.id, [ADA]);
        await commandHandlers.GetBpmnFileCommand!(new GetBpmnFileCommand(), editor.id);
        await vi.advanceTimersByTimeAsync(0);
        return editor;
    }

    it.each([
        { document: "a file", scheme: "file", source: "the local agents", names: ["AI"] },
        { document: "a designIQ document", scheme: "designiq", source: "its room", names: ["Ada"] },
        { document: "an old revision", scheme: "git", source: "nobody", names: undefined },
    ])("shows $source on $document", async ({ scheme, names }) => {
        const editor = await open(scheme);

        const shown = editor.postedOfType<PeerPresenceQuery>("PeerPresenceQuery").at(-1);
        expect(shown?.peers.map(({ user }) => user.name)).toEqual(names);
    });

    it("shares what the page reports as selected and pointed at with the document's room", async () => {
        const editor = await open("designiq");
        const { commandHandlers } = feature.editorContribution;

        await commandHandlers.EditorSelectionChangedCommand!(
            new EditorSelectionChangedCommand(["Task_2"]),
            editor.id,
        );
        await commandHandlers.EditorPointerMovedCommand!(
            new EditorPointerMovedCommand({ x: 10, y: 20 }),
            editor.id,
        );

        expect(rooms.canvasesIn(editor.id)).toEqual([
            { selection: ["Task_2"], cursor: { x: 10, y: 20 } },
        ]);
    });

    it("leaves the room when the host shuts down", async () => {
        await open("designiq");
        expect(rooms.openSeats).toBe(1);

        feature.dispose();

        expect(rooms.openSeats).toBe(0);
    });
});

import type { Peer } from "@miragon/bpmn-modeler-types";
import { beforeEach, describe, expect, it } from "vitest";

import { RoomCanvas, RoomPresence, RoomPresenceSource } from "../presence/port/RoomPresenceSource";

/** One {@link RoomPresenceSource} adapter and the room behind `documentUri`, which starts empty. */
export interface RoomPresenceSourceContractFixture {
    readonly source: RoomPresenceSource;
    readonly documentUri: string;
    setPeers(peers: Peer[]): void;
    /** What the others see of our editors, one entry per editor that is there. */
    canvasesInRoom(): RoomCanvas[];
    /** Whether the host has a designIQ to ask. */
    setAvailable(available: boolean): void;
}

const peer = (name: string, cursor: RoomCanvas["cursor"] = null): Peer => ({
    clientId: 7,
    user: { name, color: "#0e7490", colorSlot: 1, kind: "human" },
    canvas: { cursor, selection: ["Task_1"] },
});

const selecting = (...selection: string[]): RoomCanvas => ({ selection, cursor: null });

/** The rules the core relies on to take part in a live room, a real one or one in memory. */
export function describeRoomPresenceSourceContract(
    adapter: string,
    createFixture: () => RoomPresenceSourceContractFixture,
): void {
    describe(`${adapter} keeps the RoomPresenceSource contract`, () => {
        let fixture: RoomPresenceSourceContractFixture;

        beforeEach(() => {
            fixture = createFixture();
        });

        const openRoom = async (): Promise<RoomPresence> => {
            const room = await fixture.source.open(fixture.documentUri);
            if (!room) throw new Error("the room did not open");
            return room;
        };

        it("answers without a room when there is none to be had, and opens it later", async () => {
            fixture.setAvailable(false);
            expect(await fixture.source.open(fixture.documentUri)).toBeUndefined();

            fixture.setAvailable(true);
            expect(await fixture.source.open(fixture.documentUri)).toBeDefined();
        });

        it("tells who is there at once, then every change", async () => {
            fixture.setPeers([peer("Ada")]);
            const room = await openRoom();
            const seen: string[][] = [];

            room.onPeers((peers) => seen.push(peers.map(({ user }) => user.name)));
            expect(seen).toEqual([["Ada"]]);
            fixture.setPeers([peer("Ada"), peer("Bo")]);
            fixture.setPeers([]);

            expect(seen).toEqual([["Ada"], ["Ada", "Bo"], []]);
        });

        it("shows the room nothing of an editor that published nothing", async () => {
            await openRoom();

            expect(fixture.canvasesInRoom()).toEqual([]);
        });

        it("tells an empty selection from an editor that withdrew", async () => {
            const room = await openRoom();

            room.publish(selecting("Task_1", "Flow_1"));
            expect(fixture.canvasesInRoom()).toEqual([selecting("Task_1", "Flow_1")]);
            room.publish(selecting());
            expect(fixture.canvasesInRoom()).toEqual([selecting()]);
            room.publish(null);
            expect(fixture.canvasesInRoom()).toEqual([]);
        });

        it("carries the pointer both ways", async () => {
            const room = await openRoom();
            const seen: unknown[] = [];
            room.onPeers((peers) => seen.push(peers[0]?.canvas?.cursor));

            fixture.setPeers([peer("Ada", { x: 1.5, y: -2 })]);
            expect(seen).toEqual([undefined, { x: 1.5, y: -2 }]);

            const pointing = { selection: ["Task_1"], cursor: { x: 10, y: 20.5 } };
            room.publish(pointing);
            expect(fixture.canvasesInRoom()).toEqual([pointing]);
        });

        it("leaves the room and falls silent once disposed", async () => {
            const room = await openRoom();
            const seen: unknown[] = [];
            room.onPeers((peers) => seen.push(peers));
            room.publish(selecting("Task_1"));

            room.dispose();
            room.dispose();
            room.publish(selecting("Task_2"));
            fixture.setPeers([peer("Ada")]);

            expect(fixture.canvasesInRoom()).toEqual([]);
            expect(seen).toEqual([[]]);
        });
    });
}

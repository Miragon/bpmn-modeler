import { PeerPresenceQuery } from "@miragon/bpmn-modeler-shared";
import type { Peer } from "@miragon/bpmn-modeler-types";
import { describe, expect, it } from "vitest";

import { PeerSnapshot } from "./peerSnapshot";

class ShownPeers {
    peers: readonly Peer[] | undefined;

    show(peers: readonly Peer[]): void {
        this.peers = peers;
    }
}

const peer = (name: string): Peer => ({
    clientId: 1,
    user: { name, color: "#0e7490", colorSlot: 1, kind: "agent" },
    canvas: { cursor: null, selection: ["Task_1"] },
});

describe("PeerSnapshot", () => {
    it("shows each snapshot on the live surface, an empty one included", () => {
        const snapshot = new PeerSnapshot();
        const view = new ShownPeers();
        snapshot.showOn(view);

        snapshot.handlers.PeerPresenceQuery(new PeerPresenceQuery([peer("Ada")]));
        expect(view.peers).toEqual([peer("Ada")]);
        snapshot.handlers.PeerPresenceQuery(new PeerPresenceQuery([]));
        expect(view.peers).toEqual([]);
    });

    it("hands the newest snapshot to a surface built after it arrived", () => {
        const snapshot = new PeerSnapshot();
        snapshot.handlers.PeerPresenceQuery(new PeerPresenceQuery([peer("Ada")]));
        snapshot.handlers.PeerPresenceQuery(new PeerPresenceQuery([peer("Bo")]));
        const view = new ShownPeers();
        snapshot.showOn(view);
        expect(view.peers).toEqual([peer("Bo")]);
    });

    it("leaves the surface before alone once another took its place", () => {
        const snapshot = new PeerSnapshot();
        const [before, after] = [new ShownPeers(), new ShownPeers()];
        snapshot.showOn(before);
        snapshot.showOn(after);
        snapshot.handlers.PeerPresenceQuery(new PeerPresenceQuery([peer("Ada")]));
        expect(before.peers).toEqual([]);
        expect(after.peers).toEqual([peer("Ada")]);
    });

    it("keeps a snapshot while the surface shows no presence", () => {
        const snapshot = new PeerSnapshot();
        snapshot.showOn(undefined);
        snapshot.handlers.PeerPresenceQuery(new PeerPresenceQuery([peer("Ada")]));
        const view = new ShownPeers();
        snapshot.showOn(view);
        expect(view.peers).toEqual([peer("Ada")]);
    });
});

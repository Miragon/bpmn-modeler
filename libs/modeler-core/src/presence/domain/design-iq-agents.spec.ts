import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import type {
    CanvasPresence as DrawnCanvasPresence,
    Peer as DrawnPeer,
    PeerUser as DrawnPeerUser,
} from "@miragon/bpmn-modeler-types/domain";
import { describe, expect, expectTypeOf, it } from "vitest";

import {
    agentPaths,
    agentPeers,
    agentsFolder,
    AgentView,
    CanvasPresence,
    Peer,
    PeerUser,
} from "./design-iq-agents";

const cases = JSON.parse(
    readFileSync(resolve(__dirname, "design-iq-agents.cases.json"), "utf8"),
) as {
    folder: { name: string; system: Parameters<typeof agentsFolder>[0]; folder: string | null }[];
    reader: { name: string; view: AgentView; peers: Omit<Peer, "clientId">[]; paths?: string[] }[];
};

describe("the copy of designIQ's contract", () => {
    it.each(cases.folder)("finds the records' folder: $name", ({ system, folder }) => {
        expect(agentsFolder(system) ?? null).toBe(folder);
    });

    it.each(cases.reader)("reads the agents: $name", ({ view, peers, paths }) => {
        const agents = agentPeers(view);

        expect(agents.map(({ clientId: _, ...peer }) => peer)).toEqual(peers);
        expect(new Set(agents.map(({ clientId }) => clientId)).size).toBe(agents.length);
        if (paths !== undefined) expect(agentPaths(view)).toEqual(paths);
    });

    it("gives a peer the shape the page draws", () => {
        expectTypeOf<Peer>().toEqualTypeOf<DrawnPeer>();
        expectTypeOf<PeerUser>().toEqualTypeOf<DrawnPeerUser>();
        expectTypeOf<CanvasPresence>().toEqualTypeOf<DrawnCanvasPresence>();
    });
});

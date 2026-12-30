import type { Peer } from "@miragon/bpmn-modeler-types/domain";
import { describe, expect, it } from "vitest";

import { hasPointerAudience } from "./pointerAudience";

const peer = (kind: "human" | "agent"): Peer => ({
    clientId: 1,
    user: { name: kind, color: "#0e7490", colorSlot: 1, kind },
});

describe("hasPointerAudience", () => {
    it.each([
        { who: "nobody", peers: [], audience: false },
        { who: "an agent, which sees no canvas", peers: [peer("agent")], audience: false },
        { who: "a person", peers: [peer("human")], audience: true },
        { who: "a person after an agent", peers: [peer("agent"), peer("human")], audience: true },
    ])("with $who in the room: $audience", ({ peers, audience }) => {
        expect(hasPointerAudience(peers)).toBe(audience);
    });
});

import type { Peer } from "@miragon/bpmn-modeler-types/domain";
import { beforeEach, describe, expect, it } from "vitest";

import { PeerDelivery } from "./peerDelivery";

const agentOn = (...selection: string[]): Peer[] => [
    {
        clientId: 1,
        user: { name: "AI · Claude Code", color: "#92610a", colorSlot: 0, kind: "agent" },
        canvas: { cursor: null, selection },
    },
];

describe("PeerDelivery", () => {
    let delivery: PeerDelivery;

    beforeEach(() => {
        delivery = new PeerDelivery();
    });

    it("owes a page nothing until it asked for its document", () => {
        expect(delivery.isDue(agentOn("Task_1"))).toBe(false);
    });

    it("owes a page that asked its first snapshot, an empty one included", () => {
        delivery.pageAsked();

        expect(delivery.isDue([])).toBe(true);
    });

    it("owes only a snapshot that differs from the one sent last", () => {
        delivery.pageAsked();
        delivery.sent(agentOn("Task_1"));

        expect(delivery.isDue(agentOn("Task_1"))).toBe(false);
        expect(delivery.isDue(agentOn("Task_2"))).toBe(true);
        expect(delivery.isDue([])).toBe(true);
    });

    it("owes a page that asks again the same snapshot again", () => {
        delivery.pageAsked();
        delivery.sent(agentOn("Task_1"));
        delivery.pageAsked();

        expect(delivery.isDue(agentOn("Task_1"))).toBe(true);
    });

    it("owes a snapshot that never arrived again", () => {
        delivery.pageAsked();
        delivery.sent([]);
        delivery.missed([]);

        expect(delivery.isDue([])).toBe(true);
    });

    it("keeps to the newer snapshot when an older one turns out not to have arrived", () => {
        delivery.pageAsked();
        delivery.sent(agentOn("Task_1"));
        delivery.sent(agentOn("Task_2"));
        delivery.missed(agentOn("Task_1"));

        expect(delivery.isDue(agentOn("Task_2"))).toBe(false);
    });
});

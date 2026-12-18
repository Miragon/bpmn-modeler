import { describe, expect, it } from "vitest";

import { type PairRow, pairLines } from "./pairLines";

const row = (overrides: Partial<PairRow>): PairRow => ({
    localKind: "rename",
    peerKind: "attribute",
    relation: "same",
    elementClass: "task",
    written: true,
    lost: [],
    clash: [],
    labelsOff: false,
    misplaced: false,
    derived: false,
    ...overrides,
});

describe("pairLines", () => {
    it("keeps a pair of two kinds of edit on one task where the write holds both, and counts its labels off the play", () => {
        const lines = pairLines([
            row({}),
            row({ peerKind: "documentation", written: false, lost: ["local:Task_1.name"] }),
            row({ localKind: "move", peerKind: "rename", labelsOff: true }),
            row({ localKind: "extensionItem", peerKind: "rename", clash: [{ winner: "peer" }] }),
        ]);

        expect(lines.dTasks).toEqual({ pairs: 4, kept: 2, labelsOff: 1 });
        expect(lines.dOthers).toEqual({ pairs: 0, kept: 0, labelsOff: 0 });
    });

    it("counts events, gateways and flows apart from tasks", () => {
        const lines = pairLines([
            row({ elementClass: "gateway", localKind: "labelMove", peerKind: "move" }),
            row({ elementClass: "flow", localKind: "waypoint", peerKind: "label" }),
            row({ elementClass: "event", localKind: "rename", peerKind: "move", written: false }),
        ]);

        expect(lines.dOthers).toEqual({ pairs: 3, kept: 2, labelsOff: 0 });
    });

    it("leaves out pairs of one kind, of kinds D does not name and of different elements", () => {
        const lines = pairLines([
            row({ peerKind: "rename" }),
            row({ localKind: "append", peerKind: "rename" }),
            row({ relation: "adjacent" }),
        ]);

        expect(lines.dTasks.pairs).toBe(0);
        expect(lines.dOthers.pairs).toBe(0);
    });

    it("counts the peer's win of a property both changed where the merge was refused", () => {
        const lines = pairLines([
            row({ peerKind: "rename", written: false, clash: [{ winner: "peer" }] }),
            row({
                localKind: "move",
                peerKind: "move",
                written: false,
                clash: [{ winner: "peer" }],
            }),
            row({ localKind: "move", peerKind: "move", clash: [{ winner: "local" }] }),
            row({ localKind: "attribute", peerKind: "attribute", clash: [{ winner: "neither" }] }),
            row({
                localKind: "label",
                peerKind: "label",
                written: false,
                clash: [{ winner: "peer" }],
            }),
            row({ localKind: "append", peerKind: "append" }),
        ]);

        expect(lines.s).toEqual({
            pairs: 4,
            refused: 2,
            peerWins: 2,
            localWins: 1,
            mixed: 1,
        });
        expect(lines.sFlowLabel).toEqual({
            pairs: 1,
            refused: 1,
            peerWins: 1,
            localWins: 0,
            mixed: 0,
        });
    });

    it("sums the pairs of different elements by what became of them", () => {
        const lines = pairLines([
            row({ relation: "adjacent" }),
            row({ relation: "apart", written: false }),
            row({ relation: "apart", misplaced: true }),
            row({ relation: "adjacent", derived: true }),
            row({ relation: "apart", lost: ["peer:Task_2.name"] }),
            row({ relation: "apart", clash: [{ winner: "neither" }] }),
            row({ relation: "adjacent", labelsOff: true }),
        ]);

        expect(lines.different).toEqual({
            pairs: 7,
            written: 6,
            refused: 1,
            misplaced: 1,
            derived: 1,
            lost: 2,
            labelsOff: 1,
        });
    });
});

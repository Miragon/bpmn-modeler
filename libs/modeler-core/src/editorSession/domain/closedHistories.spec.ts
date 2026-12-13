import { describe, expect, it } from "vitest";

import { historiesToEvict, ParkedHistorySize, retainsClosedHistory } from "./closedHistories";

describe("retainsClosedHistory", () => {
    it.each([
        ["file:///work/order.bpmn", true],
        ["vscode-remote://ssh-remote+box/work/order.bpmn", true],
        ["vscode-userdata:/user/order.bpmn", true],
        ["untitled:Untitled-1", false],
        ["git:/work/order.bpmn?ref", false],
        ["vscode-vfs://github/order.bpmn", false],
        ["FILE:///work/order.bpmn", true],
    ])("keeps the history of %s: %s", (editorId, kept) => {
        expect(retainsClosedHistory(editorId, true)).toBe(kept);
    });

    it("keeps none while the user turned the restore off", () => {
        expect(retainsClosedHistory("file:///work/order.bpmn", false)).toBe(false);
    });
});

describe("historiesToEvict", () => {
    const parked = (editorId: string, closeOrder: number, size: number): ParkedHistorySize => ({
        editorId,
        closeOrder,
        size,
    });

    it.each<{ case: string; budget: number; evicted: string[] }>([
        { case: "none while all fit", budget: 60, evicted: [] },
        { case: "the earliest closed first", budget: 50, evicted: ["b"] },
        { case: "until the rest fits", budget: 25, evicted: ["b", "a"] },
        { case: "all when nothing fits", budget: 0, evicted: ["b", "a", "c"] },
    ])("evicts $case", ({ budget, evicted }) => {
        expect(
            historiesToEvict([parked("a", 2, 20), parked("b", 1, 30), parked("c", 3, 10)], budget),
        ).toEqual(evicted);
    });
});

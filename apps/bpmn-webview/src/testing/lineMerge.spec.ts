import { describe, expect, it } from "vitest";

import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import {
    diffHunks,
    lineChanges,
    mergedEdit,
    mergedLineEdit,
    mergeLines,
    mergeTexts,
    patchText,
} from "./lineMerge";
import { moveShape, renameElement } from "./peerEdits";

function merge(
    strategy: typeof mergedEdit,
    base: string,
    current: string,
    next: string,
): string | undefined {
    const hunks = strategy(base, current, next);
    return hunks && patchText(current, hunks);
}

const base = C7_ORDER_PROCESS_XML;

describe("designIQ's three-way line merges", () => {
    it("merges a local rename into a peer's rename of another element", () => {
        const local = renameElement(base, "Task_ShipOrder", "Dispatch order");
        const peer = renameElement(base, "Task_CheckOrder", "Verify order");

        for (const strategy of [mergedLineEdit, mergedEdit, mergeTexts]) {
            const merged = merge(strategy, base, peer, local);
            expect(merged).toBe(renameElement(peer, "Task_ShipOrder", "Dispatch order"));
        }
    });

    it("finds a conflict where both rename the same element", () => {
        const local = renameElement(base, "Task_CheckOrder", "Check order [L1]");
        const peer = renameElement(base, "Task_CheckOrder", "Check order [P1]");

        expect(mergedLineEdit(base, peer, local)).toBeUndefined();
        expect(mergeTexts(base, peer, local)).toBeUndefined();
        // The located region is the attribute value, which the peer's rename changed too.
        expect(mergedEdit(base, peer, local)).toBeUndefined();
    });

    it("merges two changes of one line only by the located region of the web canvas", () => {
        const line =
            '<bpmn:task id="T" name="Check" camunda:asyncBefore="true" camunda:asyncAfter="false" />';
        const text = `<a>\n${line}\n</a>\n`;
        const peer = text.replace('name="Check"', 'name="Verify"');
        const local = text.replace('asyncAfter="false"', 'asyncAfter="true"');

        expect(mergedLineEdit(text, peer, local)).toBeUndefined();
        expect(merge(mergedEdit, text, peer, local)).toBe(
            peer.replace('asyncAfter="false"', 'asyncAfter="true"'),
        );
    });

    it("merges a peer's move into a local rename of the same shape, lines apart", () => {
        const local = renameElement(base, "Task_ShipOrder", "Dispatch order");
        const peer = moveShape(base, "Task_ShipOrder", 0, 40);

        const merged = merge(mergedLineEdit, base, peer, local);

        expect(merged).toBe(renameElement(peer, "Task_ShipOrder", "Dispatch order"));
    });

    it("conflicts on two changes of the first line, which no line break leads", () => {
        expect(mergeLines("a\nb\nc", "A\nb\nc", "a\nb\nC")).toEqual([
            { at: 3, deleteCount: 2, insert: "\nC" },
        ]);
        expect(mergeLines("a\nb\nc", "A\nb\nc", "a2\nb\nc")).toBeUndefined();
    });

    it("keeps a change both made alike once only in the strict merge", () => {
        const local = renameElement(base, "Task_CheckOrder", "Verify order");

        expect(mergedLineEdit(base, local, local)).toBeUndefined();
        expect(merge(mergeTexts, base, local, local)).toBe(local);
    });

    it("lets an insertion at a peer's changed run merge, except in the strict merge", () => {
        expect(mergeLines("a\nb\nc", "a\nB\nc", "a\nb\nx\nc")).toEqual([
            { at: 3, deleteCount: 0, insert: "\nx" },
        ]);
        expect(
            mergeLines("a\nb\nc", "a\nB\nc", "a\nb\nx\nc", { edgesClash: true }),
        ).toBeUndefined();
    });

    it("lists each changed run of lines", () => {
        const peer = renameElement(base, "Task_CheckOrder", "Verify order");

        expect(lineChanges(base, peer)).toEqual([
            {
                line: 7,
                removed: ['    <bpmn:userTask id="Task_CheckOrder" name="Check order">'],
                added: ['    <bpmn:userTask id="Task_CheckOrder" name="Verify order">'],
            },
        ]);
    });

    it("writes the closing line break apart from the changed middle", () => {
        expect(diffHunks("a\nb", "a\nB\n")).toEqual([
            { at: 3, deleteCount: 0, insert: "\n" },
            { at: 2, deleteCount: 1, insert: "B" },
        ]);
        expect(patchText("a\nb", diffHunks("a\nb", "a\nB\n"))).toBe("a\nB\n");
    });
});

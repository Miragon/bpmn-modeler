import { type Hunk, patchText } from "@miragon/bpmn-modeler-shared";
import { describe, expect, it } from "vitest";

import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import { mergedEdit, mergeTexts } from "./lineMerge";
import { renameElement } from "./peerEdits";

type Merge = (base: string, current: string, next: string) => Hunk[] | undefined;

function merge(strategy: Merge, base: string, current: string, next: string): string | undefined {
    const hunks = strategy(base, current, next);
    return hunks && patchText(current, hunks);
}

const base = C7_ORDER_PROCESS_XML;

describe("designIQ's Live Host and web canvas merges", () => {
    it.each([
        ["mergeTexts", mergeTexts],
        ["mergedEdit", mergedEdit],
    ])("%s merges a local rename into a peer's rename of another element", (_name, strategy) => {
        const local = renameElement(base, "Task_ShipOrder", "Dispatch order");
        const peer = renameElement(base, "Task_CheckOrder", "Verify order");

        expect(merge(strategy, base, peer, local)).toBe(
            renameElement(peer, "Task_ShipOrder", "Dispatch order"),
        );
    });

    it("finds a conflict where both rename the same element", () => {
        const local = renameElement(base, "Task_CheckOrder", "Check order [L1]");
        const peer = renameElement(base, "Task_CheckOrder", "Check order [P1]");

        expect(mergeTexts(base, peer, local)).toBeUndefined();
        // The located region is the attribute value, which the peer's rename changed too.
        expect(mergedEdit(base, peer, local)).toBeUndefined();
    });

    it("merges two changes of one line by the web canvas's located region only", () => {
        const line =
            '<bpmn:task id="T" name="Check" camunda:asyncBefore="true" camunda:asyncAfter="false" />';
        const text = `<a>\n${line}\n</a>\n`;
        const peer = text.replace('name="Check"', 'name="Verify"');
        const local = text.replace('asyncAfter="false"', 'asyncAfter="true"');

        expect(mergeTexts(text, peer, local)).toBeUndefined();
        expect(merge(mergedEdit, text, peer, local)).toBe(
            peer.replace('asyncAfter="false"', 'asyncAfter="true"'),
        );
    });

    it("places a located region that starts the text only at the start", () => {
        const text = "head line with words\nmiddle\nend";
        const peer = "head line with words!\nmiddle\nend";
        const local = "Head line with words\nmiddle\nend";

        expect(merge(mergedEdit, text, peer, local)).toBe("Head line with words!\nmiddle\nend");
        expect(mergedEdit(text, `new\n${peer}`, local)).toBeUndefined();
    });

    it("places a located region that ends the text only at the end", () => {
        const text = "start\nmiddle\nend of the last line";
        const peer = "start\nmiddle\nEND of the last line";
        const local = "start\nmiddle\nend of the last linE";

        expect(merge(mergedEdit, text, peer, local)).toBe("start\nmiddle\nEND of the last linE");
        expect(mergedEdit(text, `${peer}\nnew`, local)).toBeUndefined();
    });

    it("does not place a located region that its context finds twice", () => {
        const row = "zzzzzzzzzz abc zzzzzzzzzz";
        const local = (second: string) => `${row.replace("abc", "abd")}\n${second}`;
        const peer = (second: string) => `Y${row.slice(1)}\n${second}`;

        expect(mergedEdit(`${row}\n${row}`, peer(row), local(row))).toBeUndefined();
        expect(merge(mergedEdit, `${row}\nother`, peer("other"), local("other"))).toBe(
            `Y${row.slice(1).replace("abc", "abd")}\nother`,
        );
    });

    it("merges nothing where the local edit changed nothing, even past the line bound", () => {
        const lines = (label: string) =>
            Array.from({ length: 600 }, (_, index) => `${label} ${index}`).join("\n");

        expect(mergedEdit(lines("line"), lines("peer"), lines("line"))).toEqual([]);
    });

    it("keeps a change both made alike once only in the Live Host's strict merge", () => {
        const both = renameElement(base, "Task_CheckOrder", "Verify order");

        expect(merge(mergeTexts, base, both, both)).toBe(both);
    });

    it("conflicts in the Live Host's merge on an insertion at the edge of a peer's change", () => {
        expect(mergeTexts("a\nb\nc\n", "a\nB\nc\n", "a\nb\nx\nc\n")).toBeUndefined();
        expect(merge(mergedEdit, "a\nb\nc\n", "a\nB\nc\n", "a\nb\nx\nc\n")).toBe("a\nB\nx\nc\n");
    });
});

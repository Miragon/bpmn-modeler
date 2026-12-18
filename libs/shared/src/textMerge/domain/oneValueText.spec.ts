import { describe, expect, it } from "vitest";

import { type ChangedRun, changedApartIn } from "./oneValueText";

const run = (start: number, end: number, ...lines: string[]): ChangedRun => ({ start, end, lines });

const alike = (a: ChangedRun, b: ChangedRun) =>
    a.start === b.start && a.end === b.end && a.lines.join("\n") === b.lines.join("\n");

// A text over lines 2 to 5, another over lines 8 to 9.
const TEXTS: [number, number][] = [
    [2, 5],
    [8, 9],
];

describe("changedApartIn", () => {
    it.each<[string, ChangedRun[], ChangedRun[], boolean]>([
        [
            "each side changed another line of one text",
            [run(3, 4, "b = 20")],
            [run(4, 5, "c = 30")],
            true,
        ],
        [
            "each side changed one line of it differently",
            [run(3, 4, "b = 20")],
            [run(3, 4, "b = 30")],
            true,
        ],
        [
            "one side changed the text's first and the other its last line",
            [run(2, 3, "x")],
            [run(5, 6, "y")],
            true,
        ],
        [
            "one side inserted a line before the text's end",
            [run(5, 5, "z")],
            [run(3, 4, "b = 20")],
            true,
        ],
        ["both made one change alike", [run(3, 4, "b = 20")], [run(3, 4, "b = 20")], false],
        [
            "one side's changes hold the other's",
            [run(3, 4, "b = 20"), run(5, 6, "d")],
            [run(3, 4, "b = 20")],
            false,
        ],
        [
            "the other side's changes hold the first side's",
            [run(3, 4, "b = 20")],
            [run(3, 4, "b = 20"), run(5, 6, "d")],
            false,
        ],
        ["only one side changed the text", [run(3, 4, "b = 20")], [run(0, 1, "name")], false],
        ["each side changed another text", [run(3, 4, "b = 20")], [run(8, 9, "q")], false],
        [
            "one side inserted at the text's first line, before its element",
            [run(2, 2, "<a/>")],
            [run(3, 4, "b")],
            false,
        ],
        [
            "one side changed the line after the text",
            [run(6, 7, "</task>")],
            [run(3, 4, "b")],
            false,
        ],
        ["neither changed anything", [], [], false],
    ])("tells whether %s", (_case, ours, theirs, apart) => {
        expect(changedApartIn(TEXTS, ours, theirs, alike)).toBe(apart);
    });

    // Held where both insert at one point and the first insertion starts the second.
    const heldIn = (a: ChangedRun, b: ChangedRun) =>
        a.start === b.start &&
        a.end === b.end &&
        (a.start !== a.end || a.lines.length <= b.lines.length) &&
        a.lines.every((line, index) => line === b.lines[index]);

    it.each<[string, ChangedRun[], ChangedRun[], boolean]>([
        [
            "the other side's insertion starts with ours and we changed another line",
            [run(3, 3, "x"), run(5, 6, "d")],
            [run(3, 3, "x", "y")],
            true,
        ],
        [
            "our insertion starts with the other side's",
            [run(3, 3, "x", "y")],
            [run(3, 3, "x")],
            false,
        ],
        [
            "our changes hold the other side's insertion and change another line",
            [run(3, 3, "x", "y"), run(5, 6, "d")],
            [run(3, 3, "x")],
            false,
        ],
        [
            "the other side's insertion starts with ours",
            [run(3, 3, "x")],
            [run(3, 3, "x", "y")],
            false,
        ],
    ])("tells, held one way only, whether %s", (_case, ours, theirs, apart) => {
        expect(changedApartIn(TEXTS, ours, theirs, heldIn)).toBe(apart);
    });

    it("finds nothing apart without a text over lines", () => {
        expect(changedApartIn([], [run(3, 4, "b")], [run(4, 5, "c")], alike)).toBe(false);
    });
});

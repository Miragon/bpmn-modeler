import { describe, expect, it } from "vitest";

import { complexityPhrase, type FileMeasure, type FunctionMeasure } from "./fileMeasure";

function fileOf(functions: readonly FunctionMeasure[]): FileMeasure {
    return { path: "libs/x/src/domain/spots.ts", codeLines: 179, functions, runsNoCode: false };
}

describe("the complexity phrase", () => {
    it.each<[string, readonly FunctionMeasure[], string]>([
        [
            "names the most complex function alone while no other shares its name",
            [
                { name: "isIn", line: 40, complexity: 2 },
                { name: "overlaps", line: 90, complexity: 5 },
            ],
            "highest complexity 5 (overlaps)",
        ],
        [
            "adds the line when another function of the file has the same name",
            [
                { name: "isIn", line: 40, complexity: 2 },
                { name: "isIn", line: 179, complexity: 5 },
                { name: "overlaps", line: 200, complexity: 3 },
            ],
            "highest complexity 5 (isIn, line 179)",
        ],
        [
            "points at the first of two equally complex functions of one name",
            [
                { name: "isIn", line: 40, complexity: 5 },
                { name: "isIn", line: 179, complexity: 5 },
            ],
            "highest complexity 5 (isIn, line 40)",
        ],
        ["says so when the file holds no function", [], "no function"],
    ])("%s", (_, functions, phrase) => {
        expect(complexityPhrase(fileOf(functions))).toBe(phrase);
    });
});

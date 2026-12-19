import type { FunctionBody } from "@miragon/architecture-testing/domain";
import { describe, expect, it } from "vitest";

import { bodyGroupLookup, equalBodyGroups, type FunctionBodySource } from "./equalFunctionBodies";

function body(name: string, shape: string, fields: Partial<FunctionBody> = {}): FunctionBody {
    return { name, line: 1, nodes: 30, shape, enclosing: [], ...fields };
}

function source(path: string, ...functionBodies: FunctionBody[]): FunctionBodySource {
    return { path, functionBodies };
}

describe("the equal function body groups", () => {
    it("hold the bodies of one shape, groups and occurrences in path and line order", () => {
        const groups = equalBodyGroups([
            source(
                "b/x.ts",
                body("late", "S", { line: 9, nodes: 44 }),
                body("other", "T", { line: 20 }),
            ),
            source(
                "a/y.ts",
                body("second", "S", { line: 7, nodes: 44 }),
                body("first", "S", { line: 3, nodes: 44 }),
                body("alone", "U"),
                body("twin", "T", { line: 30 }),
            ),
        ]);

        expect(groups).toEqual([
            {
                nodes: 44,
                occurrences: [
                    { path: "a/y.ts", line: 3, name: "first" },
                    { path: "a/y.ts", line: 7, name: "second" },
                    { path: "b/x.ts", line: 9, name: "late" },
                ],
            },
            {
                nodes: 30,
                occurrences: [
                    { path: "a/y.ts", line: 30, name: "twin" },
                    { path: "b/x.ts", line: 20, name: "other" },
                ],
            },
        ]);
    });

    it.each([
        { nodes: 29, groups: 0 },
        { nodes: 30, groups: 1 },
    ])("read a body of $nodes nodes into $groups group", ({ nodes, groups }) => {
        expect(
            equalBodyGroups([
                source("a/x.ts", body("f", "S", { nodes })),
                source("b/x.ts", body("g", "S", { nodes })),
            ]),
        ).toHaveLength(groups);
    });

    it("leave out a group whose every occurrence lies in an occurrence of one larger group", () => {
        const groups = equalBodyGroups([
            source(
                "a/x.ts",
                body("outer", "OUTER"),
                body("middle", "MIDDLE", { enclosing: [0] }),
                body("inner", "INNER", { enclosing: [0, 1] }),
            ),
            source(
                "b/x.ts",
                body("unrelated", "U"),
                body("outer", "OUTER"),
                body("middle", "MIDDLE", { enclosing: [1] }),
                body("inner", "INNER", { enclosing: [1, 2] }),
            ),
        ]);

        expect(groups.map(({ occurrences }) => occurrences.map(({ name }) => name))).toEqual([
            ["outer", "outer"],
        ]);
    });

    it.each([
        {
            case: "an occurrence outside the larger group",
            third: source("c/x.ts", body("inner", "INNER")),
        },
        {
            case: "an occurrence inside a function of another shape",
            third: source(
                "c/x.ts",
                body("holder", "H"),
                body("inner", "INNER", { enclosing: [0] }),
            ),
        },
        {
            case: "an occurrence inside another group's function",
            third: source(
                "c/x.ts",
                body("holder", "H"),
                body("inner", "INNER", { enclosing: [0] }),
                body("holder", "H"),
            ),
        },
    ])("keep a nested group with $case", ({ third }) => {
        const groups = equalBodyGroups([
            source("a/x.ts", body("outer", "OUTER"), body("inner", "INNER", { enclosing: [0] })),
            source("b/x.ts", body("outer", "OUTER"), body("inner", "INNER", { enclosing: [0] })),
            third,
        ]);

        expect(groups.map(({ occurrences }) => occurrences.map(({ name }) => name))).toContainEqual(
            ["inner", "inner", "inner"],
        );
    });

    it("leave out a nested group that a function below the floor holds in between", () => {
        const groups = equalBodyGroups([
            source(
                "a/x.ts",
                body("outer", "OUTER"),
                body("small", "SMALL", { nodes: 5, enclosing: [0] }),
                body("inner", "INNER", { enclosing: [0, 1] }),
            ),
            source(
                "b/x.ts",
                body("outer", "OUTER"),
                body("small", "SMALL", { nodes: 5, enclosing: [0] }),
                body("inner", "INNER", { enclosing: [0, 1] }),
            ),
        ]);

        expect(groups).toHaveLength(1);
    });

    it("keep a group inside functions that have no group", () => {
        const groups = equalBodyGroups([
            source("a/x.ts", body("one", "ONE"), body("inner", "INNER", { enclosing: [0] })),
            source("b/x.ts", body("two", "TWO"), body("inner", "INNER", { enclosing: [0] })),
        ]);

        expect(groups.map(({ occurrences }) => occurrences.map(({ name }) => name))).toEqual([
            ["inner", "inner"],
        ]);
    });

    it("tell which functions share a group, by file and index there", () => {
        const groupOf = bodyGroupLookup([
            source("a/x.ts", body("first", "S"), body("alone", "U"), body("twin", "T")),
            source(
                "b/x.ts",
                body("twin", "T"),
                body("second", "S"),
                body("small", "T", { nodes: 5 }),
            ),
        ]);

        expect(groupOf("a/x.ts", 0)).toBeDefined();
        expect(groupOf("a/x.ts", 0)).toBe(groupOf("b/x.ts", 1));
        expect(groupOf("a/x.ts", 2)).toBe(groupOf("b/x.ts", 0));
        expect(groupOf("a/x.ts", 2)).not.toBe(groupOf("a/x.ts", 0));
        expect([groupOf("a/x.ts", 1), groupOf("b/x.ts", 2), groupOf("c/x.ts", 0)]).toEqual([
            undefined,
            undefined,
            undefined,
        ]);
    });
});

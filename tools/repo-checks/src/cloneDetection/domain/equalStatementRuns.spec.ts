import type {
    FunctionBody,
    ListedStatement,
    StatementList,
} from "@miragon/architecture-testing/domain";
import { describe, expect, it } from "vitest";

import { equalRunGroups, type StatementListSource } from "./equalStatementRuns";

function fn(name: string, fields: Partial<FunctionBody> = {}): FunctionBody {
    return { name, line: 1, nodes: 10, shape: `body of ${name}`, enclosing: [], ...fields };
}

/** `"A2"` is a statement of shape A that holds 2 statements; the lines count up from `firstLine`. */
function list(enclosing: number[], firstLine: number, ...statements: string[]): StatementList {
    return {
        enclosing,
        statements: statements.map((statement, index): ListedStatement => ({
            line: firstLine + index,
            statements: Number(statement.slice(1) || 1),
            shape: statement[0],
        })),
    };
}

function source(
    path: string,
    functionBodies: FunctionBody[],
    ...statementLists: StatementList[]
): StatementListSource {
    return { path, functionBodies, statementLists };
}

function namesAndLengths(sources: StatementListSource[]) {
    return equalRunGroups(sources).map(({ occurrences, statements }) => ({
        names: occurrences.map(({ name }) => name),
        statements,
    }));
}

describe("the equal statement run groups", () => {
    it("hold three statements written alike in two functions, at each run's first line", () => {
        const groups = equalRunGroups([
            source("b/y.ts", [fn("g")], list([0], 4, "X", "A2", "B2", "C")),
            source("a/x.ts", [fn("f")], list([0], 10, "A2", "B2", "C", "Y")),
        ]);

        expect(groups).toEqual([
            {
                statements: 3,
                occurrences: [
                    { path: "a/x.ts", line: 10, name: "f" },
                    { path: "b/y.ts", line: 5, name: "g" },
                ],
            },
        ]);
    });

    it("name a run after the innermost function around it", () => {
        const [group] = equalRunGroups([
            source(
                "a/x.ts",
                [fn("outer"), fn("callback", { enclosing: [0] })],
                list([0, 1], 3, "A2", "B2", "C"),
            ),
            source("b/y.ts", [fn("g")], list([0], 4, "A2", "B2", "C")),
        ]);

        expect(group.occurrences.map(({ name }) => name)).toEqual(["callback", "g"]);
    });

    it.each([
        { case: "three statements that hold 5", run: ["A2", "B2", "C"], groups: 1 },
        { case: "three statements that hold 4", run: ["A2", "B", "C"], groups: 0 },
        { case: "two statements that hold 6", run: ["A3", "B3"], groups: 0 },
    ])("find $groups group for $case", ({ run, groups }) => {
        expect(
            equalRunGroups([
                source("a/x.ts", [fn("f")], list([0], 1, ...run, "X")),
                source("b/y.ts", [fn("g")], list([0], 1, ...run, "Y")),
            ]),
        ).toHaveLength(groups);
    });

    it("find no group for two statements at the end of two blocks", () => {
        expect(
            equalRunGroups([
                source("a/x.ts", [fn("f")], list([0], 1, "X", "A3", "B3")),
                source("b/y.ts", [fn("g")], list([0], 1, "Y", "A3", "B3")),
            ]),
        ).toEqual([]);
    });

    it("tell runs of other statements apart among many shapes", () => {
        const shapes = Array.from("abcdefghijklm");
        const numbered = (...indices: number[]): string[] =>
            indices.map((index) => `${shapes[index]}2`);

        expect(
            equalRunGroups([
                source("a/x.ts", [fn("all")], list([0], 1, ...shapes)),
                source("b/y.ts", [fn("f")], list([0], 1, ...numbered(1, 12, 3))),
                source("c/z.ts", [fn("g")], list([0], 1, ...numbered(11, 2, 3))),
            ]),
        ).toEqual([]);
    });

    it("report a longer run once, at its full length", () => {
        expect(
            namesAndLengths([
                source("a/x.ts", [fn("f")], list([0], 1, "X", "A", "B", "C", "D", "E")),
                source("b/y.ts", [fn("g")], list([0], 1, "A", "B", "C", "D", "E", "Y")),
            ]),
        ).toEqual([{ names: ["f", "g"], statements: 5 }]);
    });

    it("report what three functions share, not the longer run two of them share after the same start", () => {
        expect(
            namesAndLengths([
                source("a/x.ts", [fn("f")], list([0], 1, "A2", "B2", "C", "D", "E")),
                source("b/y.ts", [fn("g")], list([0], 1, "A2", "B2", "C", "D", "E")),
                source("c/z.ts", [fn("h")], list([0], 1, "A2", "B2", "C", "Z")),
            ]),
        ).toEqual([{ names: ["f", "g", "h"], statements: 3 }]);
    });

    it("report a run of its own that starts where a third function joins", () => {
        expect(
            namesAndLengths([
                source("a/x.ts", [fn("f")], list([0], 1, "A", "B2", "C2", "D")),
                source("b/y.ts", [fn("g")], list([0], 1, "A", "B2", "C2", "D")),
                source("c/z.ts", [fn("h")], list([0], 1, "Z", "B2", "C2", "D")),
            ]),
        ).toEqual([
            { names: ["f", "g"], statements: 4 },
            { names: ["f", "g", "h"], statements: 3 },
        ]);
    });

    it.each([
        {
            case: "two blocks of one function",
            sources: [
                source(
                    "a/x.ts",
                    [fn("f")],
                    list([0], 1, "A2", "B2", "C"),
                    list([0], 9, "A2", "B2", "C"),
                ),
            ],
            groups: 0,
        },
        {
            case: "two callbacks of one function",
            sources: [
                source(
                    "a/x.ts",
                    [fn("f"), fn("first", { enclosing: [0] }), fn("second", { enclosing: [0] })],
                    list([0, 1], 1, "A2", "B2", "C"),
                    list([0, 2], 9, "A2", "B2", "C"),
                ),
            ],
            groups: 0,
        },
        {
            case: "two functions of one file",
            sources: [
                source(
                    "a/x.ts",
                    [fn("f"), fn("g")],
                    list([0], 1, "A2", "B2", "C"),
                    list([1], 9, "A2", "B2", "C"),
                ),
            ],
            groups: 1,
        },
    ])("find $groups group for a run in $case", ({ sources, groups }) => {
        expect(equalRunGroups(sources)).toHaveLength(groups);
    });

    it.each([
        {
            case: "the two functions have one body",
            left: [fn("f", { nodes: 40, shape: "SAME" })],
            right: [fn("g", { nodes: 40, shape: "SAME" })],
            lists: [[0], [0]],
            groups: 0,
        },
        {
            case: "functions around the two have one body",
            left: [fn("outer", { nodes: 40, shape: "SAME" }), fn("f", { enclosing: [0] })],
            right: [fn("outer", { nodes: 40, shape: "SAME" }), fn("g", { enclosing: [0] })],
            lists: [
                [0, 1],
                [0, 1],
            ],
            groups: 0,
        },
        {
            case: "the two functions have bodies of two groups",
            left: [fn("f", { nodes: 40, shape: "ONE" }), fn("twin", { nodes: 40, shape: "TWO" })],
            right: [fn("g", { nodes: 40, shape: "TWO" }), fn("twin", { nodes: 40, shape: "ONE" })],
            lists: [[0], [0]],
            groups: 1,
        },
    ])("find $groups group where $case", ({ left, right, lists, groups }) => {
        expect(
            equalRunGroups([
                source("a/x.ts", left, list(lists[0], 1, "A2", "B2", "C")),
                source("b/y.ts", right, list(lists[1], 1, "A2", "B2", "C")),
            ]),
        ).toHaveLength(groups);
    });
});

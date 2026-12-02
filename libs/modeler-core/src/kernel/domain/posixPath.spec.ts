import { posix } from "node:path";
import { describe, expect, it } from "vitest";

import { basename, dirname, extname, normalize, relative } from "./posixPath";

const EDGE_CASES: readonly string[] = [
    "",
    ".",
    "..",
    "...",
    "/",
    "//",
    "///",
    "a",
    "a/",
    "a//",
    "/a",
    "//a",
    "/a/",
    "./a",
    "./a/",
    "../a",
    "a/..",
    "a/../..",
    "/..",
    "/../a",
    "/a/../../b",
    "a/./b",
    "a//b",
    "/a///b//",
    "./",
    "../",
    "../../a/b/../c",
    ".a",
    "a.",
    "..a",
    ".a.",
    "a.b",
    "a.b.c",
    "/a.b/c",
    "/a/b.c/",
    "/repo/.camunda/templates.json",
    "/repo/.bpmnlintrc",
    "/c:/repo/process.bpmn",
    "file:///c%3A/repo/form.form",
];

// Every path of up to five characters over these covers the cases a hand-picked table misses.
const ALPHABET = ["a", ".", "/"];
const MAX_GENERATED_LENGTH = 5;

function pathsUpTo(length: number): string[] {
    const paths = [""];
    let previous = [""];
    for (let size = 1; size <= length; size++) {
        previous = previous.flatMap((path) => ALPHABET.map((character) => path + character));
        paths.push(...previous);
    }
    return paths;
}

const GENERATED = pathsUpTo(MAX_GENERATED_LENGTH);
const ALL_PATHS = [...EDGE_CASES, ...GENERATED];
const ABSOLUTE_PAIRS = [
    ...EDGE_CASES.map((path) => `/${path}`).flatMap((from) =>
        EDGE_CASES.map((to) => [from, `/${to}`] as const),
    ),
    ...pathsUpTo(3).flatMap((from) => pathsUpTo(3).map((to) => [`/${from}`, `/${to}`] as const)),
];

function differencesFromNode(
    ownFunction: (path: string) => string,
    nodeFunction: (path: string) => string,
): string[] {
    return ALL_PATHS.filter((path) => ownFunction(path) !== nodeFunction(path)).map(
        (path) => `${JSON.stringify(path)}: ${ownFunction(path)} != ${nodeFunction(path)}`,
    );
}

describe("posixPath matches node:path's posix functions", () => {
    it.each([
        { name: "basename", ownFunction: basename, nodeFunction: posix.basename },
        { name: "dirname", ownFunction: dirname, nodeFunction: posix.dirname },
        { name: "extname", ownFunction: extname, nodeFunction: posix.extname },
        { name: "normalize", ownFunction: normalize, nodeFunction: posix.normalize },
    ])("$name over every edge case and generated path", ({ ownFunction, nodeFunction }) => {
        expect(differencesFromNode(ownFunction, nodeFunction)).toEqual([]);
    });

    it("relative between any two absolute paths", () => {
        const differences = ABSOLUTE_PAIRS.filter(
            ([from, to]) => relative(from, to) !== posix.relative(from, to),
        ).map(([from, to]) => `${from} -> ${to}: ${relative(from, to)}`);
        expect(differences).toEqual([]);
    });
});

describe("relative", () => {
    it.each([
        { from: "a", to: "b", expected: "../b" },
        { from: "../a", to: "b", expected: "../b" },
        { from: "", to: "a/b", expected: "a/b" },
        { from: "a/b", to: "a/b/", expected: "" },
    ])(
        "reads relative paths from the root, not the process's directory: $from -> $to",
        ({ from, to, expected }) => {
            expect(relative(from, to)).toBe(expected);
            expect(relative(from, to)).toBe(
                posix.relative(posix.resolve("/", from), posix.resolve("/", to)),
            );
        },
    );
});

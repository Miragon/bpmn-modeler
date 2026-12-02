import { describe, expect, it } from "vitest";

import { folderTableRules } from "./folderTableRules";
import { buildImportGraph } from "../service/buildImportGraph";
import type { Violation } from "./knownExceptions";

const { misplacedFiles, unlistedReads } = folderTableRules({
    reads: new Map([
        ["base", []],
        ["left", ["base"]],
        ["right", ["base"]],
        ["top", ["base", "left", "right"]],
    ]),
    roles: ["domain", "service"],
    folderNoun: "layer",
});

function importsOf(...specifiers: string[]): string {
    return specifiers.map((specifier) => `import "${specifier}";`).join("\n");
}

/** Every import here is allowed by both rules. */
const TREE = [
    { path: "index.ts", text: importsOf("./top/service/run", "./left/domain/l") },
    { path: "features/extra.ts", text: importsOf("../right/domain/r") },
    { path: "base/domain/b.ts", text: importsOf("lodash") },
    { path: "base/service/b.ts", text: importsOf("../domain/b") },
    { path: "left/domain/l.ts", text: importsOf("../../base/domain/b") },
    { path: "right/domain/r.ts", text: importsOf("../../base/domain/b") },
    { path: "top/domain/deep/t.ts", text: importsOf("../../../left/domain/l") },
    {
        path: "top/service/run.ts",
        text: importsOf("../domain/deep/t", "../../right/domain/r", "../../base/service/b"),
    },
];

function asText({ from, to }: Violation): string {
    return `${from} -> ${to}`;
}

function violationsWith(
    path: string,
    text: string,
    ...otherFiles: { path: string; text: string }[]
): { placement: string[]; reads: string[] } {
    const graph = buildImportGraph([...TREE, ...otherFiles, { path, text }]);
    return {
        placement: misplacedFiles(graph).map(asText),
        reads: unlistedReads(graph).map(asText),
    };
}

describe("folderTableRules", () => {
    it("pass a tree whose files sit in a listed folder's allowed role and read only what it lists", () => {
        expect(violationsWith("left/service/x.ts", importsOf("../domain/l"))).toEqual({
            placement: [],
            reads: [],
        });
    });

    it.each([
        { name: "an unlisted folder", path: "loose/domain/x.ts" },
        { name: "a listed folder nested in another", path: "top/left/domain/x.ts" },
        { name: "a role folder at the root", path: "domain/x.ts" },
        { name: "a role the table does not allow", path: "left/port/x.ts" },
        { name: "an adapter", path: "right/adapter/out/x.ts" },
    ])("flag a file in $name, named with the folder noun", ({ path }) => {
        expect(violationsWith(path, "")).toEqual({
            placement: [`${path} -> (no layer)`],
            reads: [],
        });
    });

    it.each(["main.ts", "features/more.ts", "loose/x.ts", "left/helpers/x.ts"])(
        "leave %s, in no role folder, to the role-folder rule",
        (path) => {
            expect(violationsWith(path, "").placement).toEqual([]);
        },
    );

    it.each([
        {
            name: "a folder → one it does not list",
            path: "base/domain/x.ts",
            to: "../../left/domain/l",
            target: "left/domain/l.ts",
        },
        {
            name: "a sibling → its sibling",
            path: "left/service/x.ts",
            to: "../../right/domain/r",
            target: "right/domain/r.ts",
        },
        {
            name: "a lower folder → a higher one",
            path: "right/domain/x.ts",
            to: "../../top/domain/deep/t",
            target: "top/domain/deep/t.ts",
        },
    ])("flag $name", ({ path, to, target }) => {
        expect(violationsWith(path, importsOf(to)).reads).toEqual([`${path} -> ${target}`]);
    });

    it.each([
        { name: "an entry → any folder", path: "main.ts", to: "./top/domain/deep/t" },
        {
            name: "an unlisted folder → a listed one",
            path: "loose/domain/x.ts",
            to: "../../top/domain/deep/t",
        },
        {
            name: "a listed folder → an unlisted one",
            path: "base/domain/x.ts",
            to: "../../loose/domain/y",
        },
        { name: "a listed folder → an entry", path: "base/domain/x.ts", to: "../../index" },
        { name: "a listed folder → a package", path: "base/domain/x.ts", to: "lodash/debounce.js" },
        {
            name: "a listed folder → a missing file",
            path: "base/domain/x.ts",
            to: "../../top/domain/gone",
        },
    ])("leave $name to the other rules", ({ path, to }) => {
        expect(
            violationsWith(path, importsOf(to), { path: "loose/domain/y.ts", text: "" }).reads,
        ).toEqual([]);
    });
});

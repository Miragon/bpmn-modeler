import {
    buildImportGraph,
    exceptionsWithoutIssue,
    filesReaching,
    folderTableRules,
    isHostModule,
    readSourceTree,
    staleExceptions,
    unexcusedViolations,
} from "@miragon/architecture-testing";
import type {
    ArchitectureRule,
    KnownException,
    Role,
    Violation,
} from "@miragon/architecture-testing";
import { describe, expect, it } from "vitest";

/**
 * Architecture gate for `@miragon/dmn-modeler-diff`, on top of the shared
 * role-folder rules the repo-level spec applies to every hexagonal workspace.
 * Each file sits in a folder by concept with `domain/` and `service/` inside, as
 * in `@miragon/bpmn-modeler-diff`. `moddle/` and `present/`, what a pane reads
 * of a result, read nothing else. No file reaches a host module, as the library
 * runs in Node and the browser. A known exception names the issue that removes
 * it, and one the code no longer needs fails the gate.
 */
const SRC_ROOT = __dirname;

/** What each folder may import besides itself. */
const FOLDER_READS: ReadonlyMap<string, readonly string[]> = new Map([
    ["moddle", []],
    ["present", []],
    ["compare", ["moddle", "present"]],
]);

/** No `port/` or `adapter/`: the library does no I/O. */
const FOLDER_ROLES: readonly Role[] = ["domain", "service"];

const { misplacedFiles, unlistedReads } = folderTableRules({
    reads: FOLDER_READS,
    roles: FOLDER_ROLES,
    folderNoun: "folder",
});

function describeViolation({ from, to }: Violation): string {
    return `${from} -> ${to}`;
}

const LIBRARY_RULES: readonly ArchitectureRule[] = [
    {
        rule: "every file in a role folder sits in a folder's domain/ or service/",
        violations: misplacedFiles,
    },
    {
        rule: "a folder imports only the folders it builds on: moddle and present none, compare moddle and present",
        violations: unlistedReads,
    },
];

const LIBRARY_EXCEPTIONS: readonly KnownException[] = [];

function importsOf(...specifiers: string[]): string {
    return specifiers.map((specifier) => `import "${specifier}";`).join("\n");
}

/** Every import here is allowed by every rule. */
const FOLDER_TREE = [
    {
        path: "index.ts",
        text: importsOf("./compare/service/computeDiff", "./present/domain/sideView"),
    },
    { path: "moddle/domain/element.ts", text: "" },
    { path: "present/domain/result.ts", text: "" },
    { path: "present/domain/sideView.ts", text: importsOf("./result") },
    {
        path: "compare/domain/table.ts",
        text: importsOf("../../moddle/domain/element", "../../present/domain/result"),
    },
    {
        path: "compare/service/computeDiff.ts",
        text: importsOf("../domain/table", "../../moddle/domain/element"),
    },
];

function violationsWith(path: string, text: string): string[] {
    const graph = buildImportGraph([...FOLDER_TREE, { path, text }]);
    return LIBRARY_RULES.flatMap(({ violations }) => violations(graph).map(describeViolation));
}

describe("library rules on a synthetic graph", () => {
    it("pass a tree whose folders read only the folders they build on", () => {
        expect(violationsWith("moddle/domain/x.ts", "")).toEqual([]);
    });

    it.each([
        {
            name: "a file in no folder",
            path: "parse/domain/x.ts",
            text: "",
            violation: "parse/domain/x.ts -> (no folder)",
        },
        {
            name: "a folder nested in another",
            path: "compare/present/domain/x.ts",
            text: "",
            violation: "compare/present/domain/x.ts -> (no folder)",
        },
        {
            name: "a port/ in a folder",
            path: "compare/port/x.ts",
            text: "",
            violation: "compare/port/x.ts -> (no folder)",
        },
        {
            name: "moddle → compare",
            path: "moddle/domain/x.ts",
            text: importsOf("../../compare/domain/table"),
            violation: "moddle/domain/x.ts -> compare/domain/table.ts",
        },
        {
            name: "present → moddle",
            path: "present/domain/x.ts",
            text: importsOf("../../moddle/domain/element"),
            violation: "present/domain/x.ts -> moddle/domain/element.ts",
        },
        {
            name: "present → compare",
            path: "present/domain/x.ts",
            text: importsOf("../../compare/domain/table"),
            violation: "present/domain/x.ts -> compare/domain/table.ts",
        },
    ])("flag $name and nothing else", ({ path, text, violation }) => {
        expect(violationsWith(path, text)).toEqual([violation]);
    });
});

describe("dmn-diff architecture", () => {
    const graph = buildImportGraph(readSourceTree(SRC_ROOT));

    it("no file transitively reaches a host module", () => {
        expect([...filesReaching(graph, isHostModule)]).toEqual([]);
    });

    it.each(LIBRARY_RULES)("$rule", ({ violations }) => {
        expect(
            unexcusedViolations(violations(graph), LIBRARY_EXCEPTIONS).map(describeViolation),
        ).toEqual([]);
    });

    it("lists no exception the code no longer needs", () => {
        const violations = LIBRARY_RULES.flatMap((rule) => rule.violations(graph));
        expect(staleExceptions(violations, LIBRARY_EXCEPTIONS)).toEqual([]);
    });

    it("names the issue that removes each exception", () => {
        expect(exceptionsWithoutIssue(LIBRARY_EXCEPTIONS)).toEqual([]);
    });
});

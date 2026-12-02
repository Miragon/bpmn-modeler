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
 * Architecture gate for `@miragon/bpmn-modeler-diff`, on top of the shared
 * role-folder rules the repo-level spec applies to every hexagonal workspace.
 * Each file sits in a folder by concept with `domain/` and `service/` inside.
 * `moddle/` reads nothing else, so it can leave for a library of its own
 * (#2466); `present/`, what a pane reads of a result, reads nothing either.
 * No file reaches a host module, as the library runs in Node and the browser. A
 * known exception names the issue that removes it, and one the code no longer
 * needs fails the gate.
 */
const SRC_ROOT = __dirname;

/** What each folder may import besides itself. */
const FOLDER_READS: ReadonlyMap<string, readonly string[]> = new Map([
    ["moddle", []],
    ["present", []],
    ["parse", ["moddle"]],
    ["compare", ["moddle", "parse", "present"]],
    ["snapshot", ["moddle", "parse", "compare"]],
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
        rule: "a folder imports only the folders it builds on: moddle and present none, parse moddle, compare moddle, parse and present, snapshot moddle, parse and compare",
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
        text: importsOf("./compare/service/computeDiff", "./snapshot/service/elementXml"),
    },
    { path: "domain.ts", text: importsOf("./moddle/domain/element", "./snapshot/domain/snapshot") },
    { path: "moddle/domain/element.ts", text: "" },
    { path: "moddle/service/loader.ts", text: importsOf("../domain/element") },
    { path: "present/domain/result.ts", text: "" },
    { path: "parse/domain/prefixes.ts", text: importsOf("../../moddle/domain/element") },
    {
        path: "parse/service/scan.ts",
        text: importsOf("../domain/prefixes", "../../moddle/service/loader"),
    },
    { path: "compare/domain/tracked.ts", text: importsOf("../../moddle/domain/element") },
    {
        path: "compare/service/computeDiff.ts",
        text: importsOf(
            "../../parse/service/scan",
            "../../present/domain/result",
            "../domain/tracked",
        ),
    },
    {
        path: "snapshot/domain/snapshot.ts",
        text: importsOf("../../compare/domain/tracked", "../../parse/domain/prefixes"),
    },
    {
        path: "snapshot/service/elementXml.ts",
        text: importsOf("../domain/snapshot", "../../parse/service/scan"),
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
            path: "layout/domain/x.ts",
            text: "",
            violation: "layout/domain/x.ts -> (no folder)",
        },
        {
            name: "a folder nested in another",
            path: "compare/parse/domain/x.ts",
            text: "",
            violation: "compare/parse/domain/x.ts -> (no folder)",
        },
        {
            name: "a port/ in a folder",
            path: "parse/port/x.ts",
            text: "",
            violation: "parse/port/x.ts -> (no folder)",
        },
        {
            name: "an adapter/ in a folder",
            path: "snapshot/adapter/out/x.ts",
            text: "",
            violation: "snapshot/adapter/out/x.ts -> (no folder)",
        },
        {
            name: "moddle → parse",
            path: "moddle/domain/x.ts",
            text: importsOf("../../parse/domain/prefixes"),
            violation: "moddle/domain/x.ts -> parse/domain/prefixes.ts",
        },
        {
            name: "present → moddle",
            path: "present/domain/x.ts",
            text: importsOf("../../moddle/domain/element"),
            violation: "present/domain/x.ts -> moddle/domain/element.ts",
        },
        {
            name: "parse → compare",
            path: "parse/domain/x.ts",
            text: importsOf("../../compare/domain/tracked"),
            violation: "parse/domain/x.ts -> compare/domain/tracked.ts",
        },
        {
            name: "compare → snapshot",
            path: "compare/domain/x.ts",
            text: importsOf("../../snapshot/domain/snapshot"),
            violation: "compare/domain/x.ts -> snapshot/domain/snapshot.ts",
        },
        {
            name: "snapshot → present",
            path: "snapshot/domain/x.ts",
            text: importsOf("../../present/domain/result"),
            violation: "snapshot/domain/x.ts -> present/domain/result.ts",
        },
    ])("flag $name and nothing else", ({ path, text, violation }) => {
        expect(violationsWith(path, text)).toEqual([violation]);
    });
});

describe("bpmn-diff architecture", () => {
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

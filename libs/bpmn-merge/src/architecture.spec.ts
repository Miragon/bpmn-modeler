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
 * Architecture gate for `@miragon/bpmn-modeler-merge`, on top of the shared
 * role-folder rules the repo-level spec applies to every hexagonal workspace.
 * The library is a pipeline of stages, each a folder with `domain/` and
 * `service/` inside, and the vocabulary they share in `kernel/`. A stage
 * imports only `kernel/` and the stages before it; `build` and `project` both
 * read `sources` and neither reads the other. No file reaches a host module:
 * the core's engine runs the library and stays host-agnostic only if the
 * library does, as the core's own check stops at its package imports. A known
 * exception names the issue that removes it, and one the code no longer needs
 * fails the gate.
 */
const SRC_ROOT = __dirname;

/** What each stage may import besides itself. */
const STAGE_READS: ReadonlyMap<string, readonly string[]> = new Map([
    ["kernel", []],
    ["classify", ["kernel"]],
    ["decide", ["kernel", "classify"]],
    ["sources", ["kernel", "classify", "decide"]],
    ["build", ["kernel", "classify", "decide", "sources"]],
    ["project", ["kernel", "classify", "decide", "sources"]],
]);

/** No `port/` or `adapter/`: the library does no I/O. */
const STAGE_ROLES: readonly Role[] = ["domain", "service"];

const { misplacedFiles, unlistedReads } = folderTableRules({
    reads: STAGE_READS,
    roles: STAGE_ROLES,
    folderNoun: "stage",
});

function describeViolation({ from, to }: Violation): string {
    return `${from} -> ${to}`;
}

const LIBRARY_RULES: readonly ArchitectureRule[] = [
    {
        rule: "every file in a role folder sits in a stage's domain/ or service/",
        violations: misplacedFiles,
    },
    {
        rule: "a stage imports only kernel/ and the stages before it, build and project not each other",
        violations: unlistedReads,
    },
];

const LIBRARY_EXCEPTIONS: readonly KnownException[] = [];

function importsOf(...specifiers: string[]): string {
    return specifiers.map((specifier) => `import "${specifier}";`).join("\n");
}

/** Every import here is allowed by every rule. */
const STAGE_TREE = [
    { path: "index.ts", text: importsOf("./build/service/buildMerged", "./decide/domain/picks") },
    { path: "domain.ts", text: importsOf("./decide/domain/picks") },
    { path: "kernel/domain/result.ts", text: "" },
    { path: "classify/domain/states.ts", text: importsOf("../../kernel/domain/result") },
    { path: "classify/service/classify.ts", text: importsOf("../domain/states") },
    {
        path: "decide/domain/picks.ts",
        text: importsOf("../../kernel/domain/result", "../../classify/domain/states"),
    },
    {
        path: "sources/service/prepare.ts",
        text: importsOf("../../classify/service/classify", "../../decide/domain/picks"),
    },
    { path: "sources/domain/sources.ts", text: "" },
    {
        path: "build/service/buildMerged.ts",
        text: importsOf("../../sources/service/prepare", "../domain/layout/repair"),
    },
    { path: "build/domain/layout/repair.ts", text: importsOf("../../../sources/domain/sources") },
    {
        path: "project/domain/paneView.ts",
        text: importsOf("../../decide/domain/picks", "../../sources/domain/sources"),
    },
];

function violationsWith(path: string, text: string): string[] {
    const graph = buildImportGraph([...STAGE_TREE, { path, text }]);
    return LIBRARY_RULES.flatMap(({ violations }) => violations(graph).map(describeViolation));
}

describe("library rules on a synthetic graph", () => {
    it("pass a tree whose stages read only kernel/ and the stages before them, build and project not each other", () => {
        expect(violationsWith("kernel/domain/x.ts", "")).toEqual([]);
    });

    it.each([
        {
            name: "a file in no stage",
            path: "layout/domain/x.ts",
            text: "",
            violation: "layout/domain/x.ts -> (no stage)",
        },
        {
            name: "a stage nested in another",
            path: "build/layout/domain/x.ts",
            text: "",
            violation: "build/layout/domain/x.ts -> (no stage)",
        },
        {
            name: "a port/ in a stage",
            path: "decide/port/x.ts",
            text: "",
            violation: "decide/port/x.ts -> (no stage)",
        },
        {
            name: "an adapter/ in a stage",
            path: "build/adapter/out/x.ts",
            text: "",
            violation: "build/adapter/out/x.ts -> (no stage)",
        },
        {
            name: "an earlier stage → a later one",
            path: "decide/domain/x.ts",
            text: importsOf("../../build/domain/layout/repair"),
            violation: "decide/domain/x.ts -> build/domain/layout/repair.ts",
        },
        {
            name: "kernel → a stage",
            path: "kernel/domain/x.ts",
            text: importsOf("../../classify/domain/states"),
            violation: "kernel/domain/x.ts -> classify/domain/states.ts",
        },
        {
            name: "project → build",
            path: "project/domain/x.ts",
            text: importsOf("../../build/domain/layout/repair"),
            violation: "project/domain/x.ts -> build/domain/layout/repair.ts",
        },
        {
            name: "build → project",
            path: "build/domain/x.ts",
            text: importsOf("../../project/domain/paneView"),
            violation: "build/domain/x.ts -> project/domain/paneView.ts",
        },
    ])("flag $name and nothing else", ({ path, text, violation }) => {
        expect(violationsWith(path, text)).toEqual([violation]);
    });
});

describe("bpmn-merge architecture", () => {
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

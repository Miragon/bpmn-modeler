import {
    buildImportGraph,
    describeDependency,
    domOnlyReferences,
    exceptionsWithoutIssue,
    findImportCycles,
    impureDomainImports,
    instability,
    isWorkspaceKind,
    readAsyncSyntax,
    readDomOnlyReferences,
    readModulePurity,
    readRuntimeDeclarations,
    readSourceTree,
    readTypeProgram,
    readWorkspaces,
    requireMatches,
    roleOf,
    RULES_BY_KIND,
    staleExceptions,
    unexcusedViolations,
    unresolvedRelativeImports,
    unstableDependencies,
    workspaceDependencies,
} from "@miragon/architecture-testing";
import type {
    ImportGraph,
    KnownException,
    SourceFile,
    Violation,
    WorkspaceKind,
} from "@miragon/architecture-testing";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Rules over every workspace at once: no import cycles inside a workspace or
 * between workspaces, no workspace depending on a less stable one (Stable
 * Dependencies Principle), the role-folder rules of each workspace's declared
 * kind, with the syntax of its port/ and domain/ files, and no DOM-only global
 * and no package but a pure module in any domain/. Type-only imports count; a
 * cycle of types still ties the files together.
 */
const REPO_ROOT = join(__dirname, "../../..");
const ASSET_EXTENSIONS = [".css", ".json", ".svg"];
// Fixtures stay in: production code imports them (the bpmn-webview dev host).
const SKIP_DIRS = ["node_modules", "dist", "coverage"];
// Read once: each workspace it is asked about costs a compiler run.
const IS_PURE_MODULE = readModulePurity(REPO_ROOT);

/** Keyed by workspace dir; each names the issue that removes it. */
const STABILITY_EXCEPTIONS: readonly KnownException[] = [];

/**
 * One blanket entry per workspace not yet moved into role folders, naming the issue that moves
 * it; pairs of files for one that moved without splitting a file, each naming the issue or the
 * step of it that removes it.
 */
const ROLE_EXCEPTIONS: readonly KnownException[] = [];

/** Keyed by file and `<form> <name>`, such as `const OPEN`; each names the issue that removes it. */
const PORT_VALUE_EXCEPTIONS: readonly KnownException[] = [];

/** Keyed by file and specifier, so a new domain/ file is reported; each names the issue that removes it. */
const DOMAIN_IMPORT_EXCEPTIONS: readonly KnownException[] = [
    ...[
        "apps/modeler-bridge/src/editorSession/domain/pluginAssetUrl.ts",
        "apps/modeler-bridge/src/protocol/domain/addOnsProtocol.ts",
        "apps/modeler-bridge/src/protocol/domain/bpmnPluginsProtocol.ts",
        "apps/modeler-bridge/src/protocol/domain/deploymentProtocol.ts",
        "apps/modeler-bridge/src/protocol/domain/editorSessionProtocol.ts",
        "apps/modeler-bridge/src/protocol/domain/kernelProtocol.ts",
        "apps/modeler-bridge/src/protocol/domain/modelerProtocol.ts",
        "apps/modeler-bridge/src/protocol/domain/scriptTaskProtocol.ts",
        "apps/modeler-bridge/src/protocol/domain/templateMarketplaceProtocol.ts",
        "apps/vscode-plugin/src/diff/domain/documentRevision.ts",
        "apps/vscode-plugin/src/diff/domain/mergeEditorInputTitle.ts",
        "apps/vscode-plugin/src/shared/domain/elementIdPositions.ts",
        "apps/vscode-plugin/src/shared/domain/originHost.ts",
    ].map((from) => ({
        from,
        to: "@miragon/bpmn-modeler-core",
        until: "#2562 B10: the core's pure domain entry",
    })),
    ...[
        "tools/repo-checks/src/changeCoupling/domain/moveOnlyChanges.ts",
        "tools/repo-checks/src/changeCoupling/domain/sourceLayout.ts",
        "tools/repo-checks/src/contractSuites/domain/contractSuites.ts",
        "tools/repo-checks/src/conventionCoverage/domain/conventionCoverageFindings.ts",
        "tools/repo-checks/src/conventionCoverage/domain/hexagonalWorkspaceSources.ts",
        "tools/repo-checks/src/hostText/domain/hostText.ts",
        "tools/repo-checks/src/repeatedValueSets/domain/repeatedValueSets.ts",
        "tools/repo-checks/src/sourceFiles/domain/sourceFiles.ts",
    ].map((from) => ({
        from,
        to: "@miragon/architecture-testing",
        until: "#2562 B10: architecture-testing's role folders",
    })),
];

const workspaces = readWorkspaces(REPO_ROOT);
const workspacesWithSources = requireMatches(
    "workspaces with sources",
    workspaces.filter(({ dir }) => existsSync(join(REPO_ROOT, dir, "src"))),
).map((workspace) => ({
    ...workspace,
    graph: buildImportGraph(
        readSourceTree(join(REPO_ROOT, workspace.dir, "src"), { skipDirs: SKIP_DIRS }),
    ),
}));

describe("every workspace", () => {
    it.each(workspacesWithSources)("$name has no import cycles", ({ graph }) => {
        expect(findImportCycles(graph.edges).map((cycle) => cycle.join(", "))).toEqual([]);
    });

    // An unresolved import is a missing edge, so the cycle rule would not see it.
    it.each(workspacesWithSources)("$name resolves every relative import", ({ graph }) => {
        expect(
            unresolvedRelativeImports(graph, ASSET_EXTENSIONS).map(
                ({ from, specifier }) => `${from} → ${specifier}`,
            ),
        ).toEqual([]);
    });
});

describe("workspace dependencies", () => {
    const dependencies = workspaceDependencies(
        new Map(
            workspacesWithSources.map(({ dir, graph }) => [
                dir,
                graph.edges.map(({ specifier }) => specifier),
            ]),
        ),
        workspaces,
    );
    const unstable = unstableDependencies(dependencies);

    // The stability rule passes a cycle between workspaces of equal instability.
    it("no two workspaces import each other in a cycle", () => {
        expect(findImportCycles(dependencies).map((cycle) => cycle.join(", "))).toEqual([]);
    });

    it("no workspace imports a less stable workspace", () => {
        const stability = instability(dependencies);
        expect(
            unexcusedViolations(unstable, STABILITY_EXCEPTIONS).map((dependency) =>
                describeDependency(dependency, stability),
            ),
        ).toEqual([]);
    });

    it("lists no exception the code no longer needs", () => {
        expect(staleExceptions(unstable, STABILITY_EXCEPTIONS)).toEqual([]);
    });

    it("names the issue that removes each exception", () => {
        expect(exceptionsWithoutIssue(STABILITY_EXCEPTIONS)).toEqual([]);
    });
});

describe("role folders", () => {
    it("every workspace declares a known architecture kind", () => {
        expect(
            workspaces
                .filter(({ kind }) => !isWorkspaceKind(kind))
                .map(({ dir, kind }) => `${dir}: ${kind ?? "(none)"}`),
        ).toEqual([]);
    });

    // Test folders stay out: they hold tests and their inputs, not code with a role.
    const workspacesWithRoles = workspacesWithSources.flatMap(({ dir, kind }) => {
        if (!isWorkspaceKind(kind)) {
            return [];
        }
        const tree = readSourceTree(join(REPO_ROOT, dir, "src"));
        return [{ dir, kind, tree, graph: buildImportGraph(tree) }];
    });
    const kindRules = (Object.keys(RULES_BY_KIND) as WorkspaceKind[]).flatMap((kind) =>
        RULES_BY_KIND[kind].map(({ rule, violations }) => ({ kind, rule, violations })),
    );
    const violationsOf = ({ kind, violations }: (typeof kindRules)[number]): Violation[] =>
        workspacesWithRoles
            .filter((workspace) => workspace.kind === kind)
            .flatMap(({ dir, graph }) => violations(graph).map(inWorkspace(dir, graph)));

    it.each(kindRules)("$kind: $rule", (kindRule) => {
        expect(
            unexcusedViolations(violationsOf(kindRule), ROLE_EXCEPTIONS).map(
                ({ from, to }) => `${from} → ${to}`,
            ),
        ).toEqual([]);
    });

    it("lists no exception the code no longer needs", () => {
        expect(staleExceptions(kindRules.flatMap(violationsOf), ROLE_EXCEPTIONS)).toEqual([]);
    });

    it("names the issue that removes each exception", () => {
        expect(exceptionsWithoutIssue(ROLE_EXCEPTIONS)).toEqual([]);
    });

    // No import rule sees a value declared in place, so the port's declarations are read.
    describe("hexagonal port/ files", () => {
        const portFiles = requireMatches(
            "port/ files of hexagonal workspaces",
            workspacesWithRoles
                .filter(({ kind }) => kind === "hexagonal")
                .flatMap(({ dir, tree }) => tree.filter(isPortFile).map((file) => ({ dir, file }))),
        );
        const portValues = portFiles.flatMap(({ dir, file }) => runtimeValuesIn(dir, file));

        it("a port/ file declares only types", () => {
            expect(
                unexcusedViolations(portValues, PORT_VALUE_EXCEPTIONS).map(
                    ({ from, to, line }) =>
                        `${from}:${line} declares ${to}; a port/ file holds only interfaces, type aliases and type-only exports`,
                ),
            ).toEqual([]);
        });

        it("lists no exception the code no longer needs", () => {
            expect(staleExceptions(portValues, PORT_VALUE_EXCEPTIONS)).toEqual([]);
        });

        it("names the issue that removes each exception", () => {
            expect(exceptionsWithoutIssue(PORT_VALUE_EXCEPTIONS)).toEqual([]);
        });
    });

    // A domain that awaits waits on something outside it; that call belongs to a service.
    describe("hexagonal domain/ files", () => {
        const domainFiles = requireMatches(
            "domain/ files of hexagonal workspaces",
            workspacesWithRoles
                .filter(({ kind }) => kind === "hexagonal")
                .flatMap(({ dir, tree }) =>
                    tree.filter(isDomainFile).map((file) => ({ dir, file })),
                ),
        );

        it("a domain/ file declares no async function and awaits nothing", () => {
            expect(
                domainFiles.flatMap(({ dir, file: { path, text } }) =>
                    readAsyncSyntax(path, text).map(
                        ({ form, line }) =>
                            `${dir}/src/${path}:${line} uses ${form}; a domain/ file decides on values it is handed, a service awaits`,
                    ),
                ),
            ).toEqual([]);
        });
    });
});

// Read in the program of the config that compiles each file, so its `types` decide what is DOM-only.
describe("domain/ files of every workspace", () => {
    const domains = requireMatches(
        "workspaces with domain/ files",
        workspacesWithSources.flatMap(({ dir }) => {
            const files = readSourceTree(join(REPO_ROOT, dir, "src")).filter(isDomainFile);
            return files.length === 0 ? [] : [{ dir, files }];
        }),
    );
    // Read at load: its compiler runs can outlast a test's timeout.
    const impureImports = domains.flatMap(({ dir, files }) =>
        impureDomainImports(buildImportGraph(files), IS_PURE_MODULE).map(({ from, specifier }) => ({
            from: `${dir}/src/${from}`,
            to: specifier,
        })),
    );

    it("a domain/ file imports no package but a pure module, type-only imports included", () => {
        expect(
            unexcusedViolations(impureImports, DOMAIN_IMPORT_EXCEPTIONS).map(
                ({ from, to }) =>
                    `${from} imports ${to}, which is not pure; a domain/ file imports only modules that reach no role folder, platform module or DOM`,
            ),
        ).toEqual([]);
    });

    it("lists no exception the code no longer needs", () => {
        expect(staleExceptions(impureImports, DOMAIN_IMPORT_EXCEPTIONS)).toEqual([]);
    });

    it("names the issue that removes each exception", () => {
        expect(exceptionsWithoutIssue(DOMAIN_IMPORT_EXCEPTIONS)).toEqual([]);
    });

    it(
        "reads the merge, diff and types libraries' domain entries and the protocol as pure modules, their root entries, the DMN diff's and the browser libraries not",
        { timeout: 120_000 },
        () => {
            expect(
                [
                    "@miragon/bpmn-modeler-merge/domain",
                    "@miragon/bpmn-modeler-diff/domain",
                    "@miragon/bpmn-modeler-types/domain",
                    "@miragon/bpmn-modeler-merge",
                    "@miragon/bpmn-modeler-diff",
                    "@miragon/bpmn-modeler-types",
                    "@miragon/dmn-modeler-diff",
                    "@miragon/bpmn-modeler-shared",
                    "@miragon/bpmn-modeler-browser",
                    "@miragon/bpmn-modeler-editor-chrome",
                ].filter(IS_PURE_MODULE),
            ).toEqual([
                "@miragon/bpmn-modeler-merge/domain",
                "@miragon/bpmn-modeler-diff/domain",
                "@miragon/bpmn-modeler-types/domain",
                "@miragon/bpmn-modeler-shared",
            ]);
        },
    );

    it("a domain/ file names no DOM-only global", { timeout: 120_000 }, () => {
        const references = domains.flatMap(({ dir, files }) =>
            readDomOnlyReferences(
                join(REPO_ROOT, dir),
                files.map(({ path }) => join(REPO_ROOT, dir, "src", path)),
            ),
        );

        expect(
            references.map(
                ({ file, line, name }) =>
                    `${relative(REPO_ROOT, file)}:${line} names ${name}, which only the DOM declares; a domain/ file decides on values it is handed`,
            ),
        ).toEqual([]);
    });

    describe("a global Node declares too", () => {
        let probeDir: string;
        beforeAll(() => {
            probeDir = mkdtempSync(join(tmpdir(), "dom-globals-probe-"));
        });
        afterAll(() => {
            rmSync(probeDir, { recursive: true, force: true });
        });

        // The probe brings the DOM lib itself, so the case does not hang on what a focused install leaves out.
        it.each([
            { dir: "libs/modeler-core", reported: [] },
            { dir: "libs/bpmn-merge", reported: ["console", "URL", "navigator"] },
        ])(
            "is reported in $dir only if its lib config leaves Node's types out",
            { timeout: 60_000 },
            ({ dir, reported }) => {
                const probe = join(probeDir, `${dir.replace("/", "-")}.ts`);
                writeFileSync(
                    probe,
                    '/// <reference lib="dom" />\nexport const globals = [console, new URL("a:b"), navigator];',
                );
                const program = readTypeProgram(join(REPO_ROOT, dir, "tsconfig.lib.json"), {
                    files: [probe],
                });

                expect(domOnlyReferences(program, [probe]).map(({ name }) => name)).toEqual(
                    reported,
                );
            },
        );
    });
});

function isPortFile({ path }: SourceFile): boolean {
    return roleOf(path)?.role === "port";
}

function isDomainFile({ path }: SourceFile): boolean {
    return roleOf(path)?.role === "domain";
}

function runtimeValuesIn(
    dir: string,
    { path, text }: SourceFile,
): (Violation & { readonly line: number })[] {
    return readRuntimeDeclarations(path, text).map(({ form, name, line }) => ({
        from: `${dir}/src/${path}`,
        to: `${form} ${name}`,
        line,
    }));
}

function inWorkspace(dir: string, graph: ImportGraph): (violation: Violation) => Violation {
    const files = new Set(graph.files);
    const rooted = (path: string): string => (files.has(path) ? `${dir}/src/${path}` : path);
    return ({ from, to }) => ({ from: rooted(from), to: rooted(to) });
}

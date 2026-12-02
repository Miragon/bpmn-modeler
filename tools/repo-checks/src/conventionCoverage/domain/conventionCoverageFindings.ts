import {
    type ArchitectureRule,
    type ClassImplementation,
    ENTRY_FOLDERS,
    type ImportGraph,
    type Role,
    roleOf,
} from "@miragon/architecture-testing/domain";

import type { Finding } from "../../fitness/domain/finding";
import type { FindingGroup } from "../../fitness/domain/fitnessFunction";
import type { HexagonalWorkspaceSources } from "./hexagonalWorkspaceSources";

export const CONVENTION_COVERAGE_GROUPS: readonly [FindingGroup, ...FindingGroup[]] = [
    { id: "unmapped", title: "Outside every role folder" },
    { id: "divergent-import", title: "Imports that contradict the folder" },
    { id: "misplaced-port-implementation", title: "A port implemented outside adapter/out/" },
];

const PORT_IMPLEMENTATION_ROLES: readonly Role[] = ["adapter/out", "testing"];

function code(text: string): string {
    return `\`${text}\``;
}

const ENTRY_PLACES = ["src/", ...ENTRY_FOLDERS.map((folder) => `src/${folder}/`)]
    .map(code)
    .join(" or ");

/** `hexagonalRules` are the engine's `HEXAGONAL_RULES`; the first places each file in a role folder. */
export function conventionCoverageFindings(
    workspaces: readonly HexagonalWorkspaceSources[],
    hexagonalRules: readonly ArchitectureRule[],
): Finding[] {
    const [placementRule] = hexagonalRules;
    const isPortFile = (path: string): boolean =>
        workspaces.some(({ dir }) => roleInWorkspace(dir, path) === "port");
    return workspaces.flatMap((workspace) => [
        ...hexagonalRules.flatMap((rule) => ruleFindings(workspace, rule, rule === placementRule)),
        ...portImplementationFindings(workspace, isPortFile),
    ]);
}

function roleInWorkspace(dir: string, path: string): Role | undefined {
    const sourceRoot = `${dir}/src/`;
    return path.startsWith(sourceRoot) ? roleOf(path.slice(sourceRoot.length))?.role : undefined;
}

// Unlike the blocking architecture spec, nothing is excused: the excused files are the remaining migration work.
function ruleFindings(
    { dir, graph }: HexagonalWorkspaceSources,
    rule: ArchitectureRule,
    isPlacementRule: boolean,
): Finding[] {
    const targetsByFile = new Map<string, string[]>();
    for (const { from, to } of rule.violations(graph)) {
        targetsByFile.set(from, [...(targetsByFile.get(from) ?? []), to]);
    }
    return [...targetsByFile].map(([from, targets]) => {
        const path = `${dir}/src/${from}`;
        const key = `${path} — ${rule.rule}`;
        if (isPlacementRule) {
            return {
                key,
                path,
                paths: [path],
                line: 1,
                group: "unmapped",
                message: `sits in no role folder and is no entry directly in ${ENTRY_PLACES}`,
            };
        }
        const offendingImports = importsOf(graph, from, new Set(targets));
        const importedTargets = [...new Set(offendingImports.map(({ target }) => target))];
        return {
            key,
            path,
            paths: [path],
            line: offendingImports[0]?.line ?? 1,
            group: "divergent-import",
            message: `breaks “${rule.rule}” by importing ${importedTargets.map(code).join(", ")}`,
        };
    });
}

/** A violation names `to` when the import resolves and its specifier otherwise, as `ArchitectureRule` documents. */
function importsOf(
    graph: ImportGraph,
    from: string,
    targets: ReadonlySet<string>,
): { target: string; line: number }[] {
    return graph.edges
        .filter((edge) => edge.from === from && targets.has(edge.to ?? edge.specifier))
        .map((edge) => ({ target: edge.to ?? edge.specifier, line: edge.line }))
        .sort((left, right) => left.line - right.line);
}

/**
 * Only its own workspace's services build the class, for ports that workspace declares, and none
 * of them takes such a port as a parameter: it is a handle the workspace hands out, not one a host
 * or composition supplies and a service builds only as the default.
 */
function implementsDrivingPorts(
    dir: string,
    { constructedIn, receivedIn, interfaceFiles }: ClassImplementation,
    isPortFile: (path: string) => boolean,
): boolean {
    const isOwnService = (path: string): boolean => roleInWorkspace(dir, path) === "service";
    return (
        constructedIn.length > 0 &&
        constructedIn.every(isOwnService) &&
        !receivedIn.some(
            ({ interfaceFile, files }) => isPortFile(interfaceFile) && files.some(isOwnService),
        ) &&
        interfaceFiles.filter(isPortFile).every((path) => path.startsWith(`${dir}/src/`))
    );
}

function portImplementationFindings(
    { dir, implementations }: HexagonalWorkspaceSources,
    isPortFile: (path: string) => boolean,
): Finding[] {
    const misplacedByFile = new Map<string, ClassImplementation[]>();
    for (const implementation of implementations) {
        const role = roleInWorkspace(dir, implementation.path);
        const isPlaced = role !== undefined && PORT_IMPLEMENTATION_ROLES.includes(role);
        if (
            !isPlaced &&
            implementation.interfaceFiles.some(isPortFile) &&
            !implementsDrivingPorts(dir, implementation, isPortFile)
        ) {
            misplacedByFile.set(implementation.path, [
                ...(misplacedByFile.get(implementation.path) ?? []),
                implementation,
            ]);
        }
    }
    return [...misplacedByFile].map(([path, misplaced]) => {
        const byLine = [...misplaced].sort((left, right) => left.line - right.line);
        const classes = byLine.map(({ className, interfaceFiles }) => {
            const ports = interfaceFiles.filter(isPortFile);
            const subject = className === undefined ? "an anonymous class" : code(className);
            const noun = ports.length === 1 ? "the port" : "the ports";
            return `${subject} implements ${noun} in ${ports.map(code).join(", ")}`;
        });
        return {
            key: `${path} — implements a port`,
            path,
            paths: [path],
            line: byLine[0].line,
            group: "misplaced-port-implementation",
            message: `${classes.join("; ")} outside adapter/out/ and testing/`,
        };
    });
}

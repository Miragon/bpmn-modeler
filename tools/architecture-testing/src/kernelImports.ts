import type { ImportEdge, ImportGraph } from "./importGraph";
import { workspaceOfSpecifier } from "./workspaces";
import type { Workspace } from "./workspaces";

const KERNEL = "kernel/";

/**
 * Imports from the root `kernel/` folder that leave it: a resolved file outside it, or a
 * workspace whose package name is not among `kernelLibraries`. npm packages and platform
 * modules pass; the host rules read those.
 */
export function kernelImportViolations(
    graph: ImportGraph,
    workspaces: readonly Workspace[],
    kernelLibraries: readonly string[],
): ImportEdge[] {
    return graph.edges.filter(({ from, specifier, to }) => {
        if (!from.startsWith(KERNEL)) {
            return false;
        }
        if (to !== undefined) {
            return !to.startsWith(KERNEL);
        }
        const workspace = workspaceOfSpecifier(specifier, workspaces);
        return workspace !== undefined && !kernelLibraries.includes(workspace.name);
    });
}

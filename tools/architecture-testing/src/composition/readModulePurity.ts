import { join } from "node:path";

import { compilesWithDom } from "../adapter/out/compilerProgram";
import { isPlatformModule } from "../adapter/out/hostReach";
import { pathExists, readSourceTree, readTextFile } from "../adapter/out/sourceTree";
import { readWorkspaces } from "../adapter/out/workspaces";
import { buildImportGraph } from "../service/buildImportGraph";
import { modulePurityDecision } from "../service/modulePurity";
import type { ModulePurity, WorkspaceSources } from "../service/modulePurity";
import { readPathAliases } from "../service/pathAliases";

export const modulePurity = modulePurityDecision(isPlatformModule);

/** `modulePurity` over the repo: its manifests, each workspace's `src/` and compiler program, and the aliases of `tsconfig.base.json`. */
export function readModulePurity(repoRoot: string): ModulePurity {
    const sources = readWorkspaces(repoRoot).map((workspace): WorkspaceSources => {
        const src = join(repoRoot, workspace.dir, "src");
        return {
            ...workspace,
            graph: buildImportGraph(pathExists(src) ? readSourceTree(src) : []),
        };
    });
    return modulePurity(
        sources,
        readPathAliases(readTextFile(join(repoRoot, "tsconfig.base.json"))),
        ({ dir }) => compilesWithDom(join(repoRoot, dir)),
    );
}

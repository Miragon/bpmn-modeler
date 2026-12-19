import {
    findSpecHelperCalls,
    readFunctionBodies,
    readMemberLists,
    readStatementLists,
    readTypeAliasBodies,
    readWorkspaceDirs,
} from "@miragon/architecture-testing";

import { generatedFiles } from "../../../changeCoupling/adapter/out/engineSourceStructure";
import { trackedFiles } from "../../../fitness/adapter/out/git";
import {
    basePathAliases,
    trackedScripts,
    typeEqualityFilePins,
} from "../../../repeatedValueSets/adapter/out/engineValueSetSources";
import { type CloneInventory, cloneSourcePaths } from "../../domain/cloneInventory";
import type { CloneSources } from "../../port/CloneSources";

export class EngineCloneSources implements CloneSources {
    read(repoRoot: string): CloneInventory {
        const files = trackedFiles(repoRoot);
        const scripts = trackedScripts(repoRoot, files);
        const aliases = basePathAliases(repoRoot);
        const read = new Set(cloneSourcePaths(files, generatedFiles(repoRoot, files)));
        return {
            sources: scripts
                .filter(({ path }) => read.has(path))
                .map(({ path, text }) => ({
                    path,
                    functionBodies: readFunctionBodies(path, text),
                    statementLists: readStatementLists(path, text),
                    typeAliases: readTypeAliasBodies(path, text),
                    memberLists: readMemberLists(path, text),
                })),
            workspaceDirs: readWorkspaceDirs(repoRoot),
            typePins: typeEqualityFilePins(scripts, aliases),
            specHelperCalls: findSpecHelperCalls(scripts, { aliases }),
        };
    }
}

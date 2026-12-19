import { join } from "node:path";
import * as ts from "typescript";

import { compiledFiles, configsFrom, normalizedPath } from "../adapter/out/compilerProgram";
import { readTypeProgram } from "../adapter/out/typeProgram";
import { domOnlyReferences } from "../service/domGlobals";
import type { DomGlobalReference } from "../service/domGlobals";

/**
 * `domOnlyReferences` with each file read in the program of the first config, the
 * workspace's `tsconfig.json` first and then the configs it references, that compiles
 * it: that config's `lib` and `types` decide what is DOM-only. A file no config compiles,
 * or a config the compiler refuses, throws, as no program answers for it.
 */
export function readDomOnlyReferences(
    workspaceDir: string,
    fileNames: readonly string[],
): DomGlobalReference[] {
    const rootConfig = join(workspaceDir, "tsconfig.json");
    const configs = (ts.sys.fileExists(rootConfig) ? configsFrom(rootConfig) : []).map(
        (config) => ({ config, compiles: new Set(compiledFiles(config)) }),
    );
    const filesByConfig = new Map<string, string[]>();
    for (const file of fileNames) {
        const owner = configs.find(({ compiles }) => compiles.has(normalizedPath(file)));
        if (owner === undefined) {
            throw new Error(`${file}: no config compiles it, from ${rootConfig} on`);
        }
        filesByConfig.set(owner.config, [...(filesByConfig.get(owner.config) ?? []), file]);
    }
    return [...filesByConfig].flatMap(([config, files]) =>
        domOnlyReferences(readTypeProgram(config, { files }), files),
    );
}

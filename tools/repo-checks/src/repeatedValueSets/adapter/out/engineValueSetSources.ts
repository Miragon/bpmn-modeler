import {
    findTypeEqualityPins,
    type PathAlias,
    readPathAliases,
    readValueSets,
    SCRIPT_FILE,
    type SourceFile,
} from "@miragon/architecture-testing";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { trackedFiles } from "../../../fitness/adapter/out/git";
import {
    type FilePin,
    isValueSetSource,
    type ValueSetInventory,
} from "../../domain/repeatedValueSets";
import type { ValueSetSources } from "../../port/ValueSetSources";

export function trackedScripts(repoRoot: string, files = trackedFiles(repoRoot)): SourceFile[] {
    return files
        .filter((path) => SCRIPT_FILE.test(path))
        .map((path) => ({ path, text: readFileSync(join(repoRoot, path), "utf8") }));
}

export function basePathAliases(repoRoot: string): PathAlias[] {
    const tsconfig = join(repoRoot, "tsconfig.base.json");
    return existsSync(tsconfig) ? readPathAliases(readFileSync(tsconfig, "utf8")) : [];
}

export function typeEqualityFilePins(
    scripts: readonly SourceFile[],
    aliases: readonly PathAlias[],
): FilePin[] {
    return findTypeEqualityPins(scripts, { aliases }).flatMap(({ actualFiles, expectedFiles }) =>
        actualFiles.flatMap((path) => expectedFiles.map((pinnedPath) => ({ path, pinnedPath }))),
    );
}

export class EngineValueSetSources implements ValueSetSources {
    read(repoRoot: string): ValueSetInventory {
        const scripts = trackedScripts(repoRoot);
        return {
            occurrences: scripts
                .filter(({ path }) => isValueSetSource(path))
                .flatMap(({ path, text }) =>
                    readValueSets(path, text).map((set) => ({ path, ...set })),
                ),
            pins: typeEqualityFilePins(scripts, basePathAliases(repoRoot)),
        };
    }
}

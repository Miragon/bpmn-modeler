import { compiledFiles, configsFrom, requireMatches } from "@miragon/architecture-testing";
import { existsSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { describe, expect, it } from "vitest";

import { lintedFiles } from "./lint/adapter/out/oxlint";

/**
 * Oxlint takes a file's compiler options from the nearest `tsconfig.json` and the configs it
 * references. A file none of them includes is linted without the path aliases, so an import only an
 * alias resolves is `any` and the type-aware rules pass it.
 */
const REPO_ROOT = normalize(join(__dirname, "../../.."));

function nearestTsconfig(dir: string): string | undefined {
    const config = join(dir, "tsconfig.json");
    if (existsSync(config)) {
        return config;
    }
    return dir === dirname(dir) ? undefined : nearestTsconfig(dirname(dir));
}

describe("the type information of the linted files", () => {
    it("covers every TypeScript source and test", () => {
        const sources = requireMatches(
            "TypeScript sources Oxlint lints",
            lintedFiles(REPO_ROOT).filter((path) => /\/(?:src|test)\/.*\.tsx?$/.test(path)),
        );
        const filesByConfig = new Map<string, ReadonlySet<string>>();
        const filesOf = (config: string): ReadonlySet<string> => {
            const files =
                filesByConfig.get(config) ?? new Set(configsFrom(config).flatMap(compiledFiles));
            filesByConfig.set(config, files);
            return files;
        };

        expect(
            sources.filter((path) => {
                const config = nearestTsconfig(dirname(join(REPO_ROOT, path)));
                return config === undefined || !filesOf(config).has(join(REPO_ROOT, path));
            }),
        ).toEqual([]);
    });
});

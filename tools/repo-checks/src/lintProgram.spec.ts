import { execFileSync } from "node:child_process";
import { join, normalize, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * ESLint loads `tsconfig.base.json` as one type program and lets JavaScript in, so
 * build output that matches it is type-checked too. The bundles of a locally built
 * desktop app alone take a lint run out of memory. A CI checkout holds no build
 * output, so a new output folder shows here on the machine that built it.
 */
const REPO_ROOT = normalize(join(__dirname, "../../.."));

function lintedFiles(): string[] {
    const { config } = ts.readConfigFile(join(REPO_ROOT, "tsconfig.base.json"), (path) =>
        ts.sys.readFile(path),
    );
    return ts
        .parseJsonConfigFileContent(config, ts.sys, REPO_ROOT, { allowJs: true })
        .fileNames.map((fileName) => relative(REPO_ROOT, fileName).replaceAll("\\", "/"));
}

/** A folder ignored as a whole is one entry, with a trailing slash. */
function ignoredEntries(): string[] {
    return execFileSync(
        "git",
        ["ls-files", "--others", "--ignored", "--exclude-standard", "--directory"],
        { cwd: REPO_ROOT, encoding: "utf8" },
    )
        .split("\n")
        .filter((entry) => entry !== "");
}

describe("the type program ESLint lints with", () => {
    it("holds no git-ignored file", () => {
        const linted = lintedFiles();

        expect(
            ignoredEntries().filter((entry) =>
                linted.some((file) =>
                    entry.endsWith("/") ? file.startsWith(entry) : file === entry,
                ),
            ),
            "exclude these in tsconfig.base.json",
        ).toEqual([]);
    });
});

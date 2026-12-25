import { requireMatches } from "@miragon/architecture-testing";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename, join, normalize } from "node:path";
import { describe, expect, it } from "vitest";

import { lintedFiles } from "./lint/adapter/out/oxlint";

/**
 * Oxlint has no switch to ignore an `oxlint-` comment, so an exception could slip in beside the
 * code. It belongs in `.oxlintrc.json` with its reason (docs/adr/linting.md).
 */
const REPO_ROOT = normalize(join(__dirname, "../../.."));
// The text, not the parsed comments: Oxlint reads forms the TypeScript parser does not, as `<!--`.
const DIRECTIVE = /(?:es|ox)lint-(?:disable|enable)/;
/** Files Oxlint obeys beside the root config. */
const RULES_ELSEWHERE =
    /^(?:\.oxlintrc\.jsonc?|oxlint\.config\.\w+|oxlint-suppressions\.json|\.eslintignore)$/;

function suppressedLines(text: string): number[] {
    return text.split("\n").flatMap((line, index) => (DIRECTIVE.test(line) ? [index + 1] : []));
}

function changesTheRules(path: string): boolean {
    return path !== ".oxlintrc.json" && RULES_ELSEWHERE.test(basename(path));
}

describe("inline lint suppressions", () => {
    it.each(
        ["eslint", "oxlint"].flatMap((linter) => [
            `// ${linter}-disable-next-line no-var`,
            `/* ${linter}-disable no-var -- a reason */`,
            `/* ${linter}-enable no-var */`,
            `var a = 1; // ${linter}-disable-line`,
            `<!-- ${linter}-disable-next-line`,
        ]),
    )("finds %s", (line) => {
        expect(suppressedLines(`export const a = 1;\n${line}`)).toEqual([2]);
    });

    it("are in no linted file", () => {
        const suppressions = requireMatches("files Oxlint lints", lintedFiles(REPO_ROOT)).flatMap(
            (path) =>
                suppressedLines(readFileSync(join(REPO_ROOT, path), "utf8")).map(
                    (line) => `${path}:${line}`,
                ),
        );

        expect(suppressions).toEqual([]);
    });
});

describe("files that change the lint rules beside the root config", () => {
    it.each([
        "libs/shared/.oxlintrc.json",
        ".oxlintrc.jsonc",
        "oxlint.config.ts",
        "oxlint-suppressions.json",
        "apps/bpmn-webview/.eslintignore",
    ])("include %s", (path) => {
        expect(changesTheRules(path)).toBe(true);
    });

    it("are not tracked", () => {
        const tracked = execFileSync("git", ["ls-files"], { cwd: REPO_ROOT, encoding: "utf8" });

        expect(tracked.split("\n").filter(changesTheRules)).toEqual([]);
    });
});

import { requireMatches } from "@miragon/architecture-testing";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, normalize } from "node:path";
import * as ts from "typescript";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { matchesGlobs } from "../../../.github/scripts/glob.mjs";
import { LINT_RULE_CASES } from "./__fixtures__/lintRuleCases";
import { lintedFiles, runOxlint } from "./lint/adapter/out/oxlint";

/**
 * A lint rule can stop firing without a sign: a glob matches nothing after a move, an Oxlint update
 * changes a rule. So the real `.oxlintrc.json` lints one planted violation per rule it names and per
 * exception. A wider exception shows only in the config's diff (docs/adr/linting.md).
 */
const REPO_ROOT = normalize(join(__dirname, "../../.."));
const CONFIG_FILE = ".oxlintrc.json";
const CATEGORY = "correctness";

interface Override {
    readonly files: readonly string[];
    readonly excludeFiles?: readonly string[];
    readonly rules?: Readonly<Record<string, unknown>>;
}

interface LintConfig {
    readonly jsPlugins: readonly string[];
    readonly categories: Readonly<Record<string, string>>;
    readonly rules: Readonly<Record<string, unknown>>;
    readonly overrides: readonly Override[];
}

interface Diagnostic {
    readonly code: string;
    readonly filename: string;
}

/** Stand-ins for what the cases import, so they need no installed package. */
const PACKAGES = {
    "node_modules/preact/test-utils/package.json":
        '{ "name": "test-utils", "types": "index.d.ts" }',
    "node_modules/preact/test-utils/index.d.ts":
        "export function act(callback: () => void | Promise<void>): Promise<void>;",
    "node_modules/@types/vscode/package.json": '{ "name": "@types/vscode", "types": "index.d.ts" }',
    "node_modules/@types/vscode/index.d.ts":
        'declare module "vscode" { export class Uri { readonly path: string; toString(): string } }',
    "node_modules/@types/node/package.json": '{ "name": "@types/node", "types": "index.d.ts" }',
    "node_modules/@types/node/index.d.ts": `declare module "node:test" {
    export function test(name: string, run: () => void): Promise<void>;
}`,
    "tsconfig.json": JSON.stringify({
        compilerOptions: {
            strict: true,
            noEmit: true,
            allowJs: true,
            module: "esnext",
            moduleResolution: "bundler",
            types: ["node", "vscode"],
        },
        include: ["**/*"],
    }),
};

const { config } = ts.readConfigFile(join(REPO_ROOT, CONFIG_FILE), ts.sys.readFile) as {
    config: LintConfig;
};

/** `eslint(no-var)`, `miragon(no-inline-translate-text)`: how Oxlint names the rule it reports. */
function reportedCode(rule: string): string {
    const [name, plugin = "eslint"] = rule.split("/").reverse();
    return `${plugin}(${name})`;
}

function hasCase(rule: string, isInScope: (path: string) => boolean = () => true): boolean {
    return LINT_RULE_CASES.some((row) => row.rule === rule && isInScope(row.path));
}

describe("the lint config", () => {
    let workDir: string;
    const codesByFile = new Map<string, Set<string>>();

    beforeAll(() => {
        workDir = mkdtempSync(join(tmpdir(), "lint-rules-"));
        const write = (path: string, text: string): void => {
            mkdirSync(dirname(join(workDir, path)), { recursive: true });
            writeFileSync(join(workDir, path), text);
        };
        Object.entries(PACKAGES).forEach(([path, text]) => write(path, text));
        LINT_RULE_CASES.forEach(({ path, source }) => write(path, `${source}\n`));
        for (const path of [CONFIG_FILE, ...config.jsPlugins]) {
            cpSync(join(REPO_ROOT, path), join(workDir, path));
        }
        const { diagnostics } = JSON.parse(runOxlint(workDir, ["--format", "json", "."])) as {
            diagnostics: Diagnostic[];
        };
        for (const { filename, code } of diagnostics) {
            codesByFile.set(filename, (codesByFile.get(filename) ?? new Set()).add(code));
        }
    }, 60_000);

    afterAll(() => {
        rmSync(workDir, { recursive: true, force: true });
    });

    it.each(LINT_RULE_CASES.filter(({ allowed }) => !allowed))(
        "reports $rule in $path",
        ({ rule, path }) => {
            expect([...(codesByFile.get(path) ?? [])]).toEqual([reportedCode(rule)]);
        },
    );

    it.each(LINT_RULE_CASES.filter(({ allowed }) => allowed))(
        "allows $rule in $path",
        ({ path }) => {
            expect([...(codesByFile.get(path) ?? [])]).toEqual([]);
        },
    );

    it("reports nothing in a file no case plants", () => {
        const planted = new Set(LINT_RULE_CASES.map(({ path }) => path));

        expect([...codesByFile.keys()].filter((path) => !planted.has(path))).toEqual([]);
    });

    it("plants each case at a path of its own", () => {
        const paths = LINT_RULE_CASES.map(({ path }) => path);

        expect(paths.filter((path, index) => paths.indexOf(path) !== index)).toEqual([]);
    });

    it("sets no rule without a case", () => {
        expect(Object.keys(config.rules).filter((rule) => !hasCase(rule))).toEqual([]);
    });

    it.each(config.overrides)("has a case for each rule it sets for $files", (override) => {
        const { files, excludeFiles = [], rules = {} } = override;
        const isInScope = (path: string): boolean =>
            matchesGlobs(files, path) && !matchesGlobs(excludeFiles, path);

        expect(Object.keys(rules).filter((rule) => !hasCase(rule, isInScope))).toEqual([]);
    });

    it("has no glob that matches no linted file", () => {
        const linted = requireMatches("files Oxlint lints", lintedFiles(REPO_ROOT));

        expect(
            config.overrides
                .flatMap(({ files, excludeFiles = [] }) => [...files, ...excludeFiles])
                .filter((glob) => !linted.some((path) => matchesGlobs([glob], path))),
        ).toEqual([]);
    });

    it(`turns the ${CATEGORY} category on`, () => {
        expect(config.categories).toEqual({ [CATEGORY]: "error" });
    });
});

import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

import { statisticalCases } from "../../../vitest.shared";

const CONFIG_URL = pathToFileURL(join(__dirname, "../../../stryker.config.mjs")).href;
const WORKSPACE_ONLY = "Run `corepack yarn test:mutation` from a workspace directory";

// Stryker loads the config in the directory test:mutation runs in, which a Vitest worker cannot change.
function readConfigIn(dir: string, key: "mutate" | "vitest") {
    return printAfterLoading(dir, `config[${JSON.stringify(key)}]`);
}

function printAfterLoading(dir: string, expression: string, env: NodeJS.ProcessEnv = process.env) {
    const result = spawnSync(
        process.execPath,
        [
            "--input-type=module",
            "-e",
            `const { default: config } = await import(${JSON.stringify(CONFIG_URL)});
            process.stdout.write(JSON.stringify(${expression}));`,
        ],
        { cwd: join(__dirname, "../../..", dir), encoding: "utf8", env },
    );
    return {
        value: result.status === 0 ? JSON.parse(result.stdout) : undefined,
        stderr: result.stderr,
    };
}

describe("the root Stryker config", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it.each([
        { dir: "libs/modeler-core", configFile: "vitest.config.ts" },
        { dir: "packages/bpmn-modeler", configFile: "vitest.unit.config.ts" },
    ])("runs $dir's specs with its $configFile", ({ dir, configFile }) => {
        expect(readConfigIn(dir, "vitest").value).toEqual({ configFile, related: true });
    });

    it.each([
        { case: "the repository root", dir: "." },
        { case: "a directory without a Vitest config", dir: "libs/modeler-core/src" },
    ])("refuses to run from $case", ({ dir }) => {
        const { value, stderr } = readConfigIn(dir, "vitest");

        expect(value).toBeUndefined();
        expect(stderr).toContain(WORKSPACE_ONLY);
    });

    it("gives its mutate globs from any directory", () => {
        expect(readConfigIn(".", "mutate").value).toEqual([
            "src/**/domain/**/*.ts",
            "!src/**/*.{spec,test}.ts",
        ]);
    });

    it("gives each statistical spec the mutation run's small case count", () => {
        const { STATISTICAL_SPEC_CASES: _, ...unset } = process.env;
        const { value } = printAfterLoading(
            "libs/shared",
            "process.env.STATISTICAL_SPEC_CASES",
            unset,
        );
        vi.stubEnv("STATISTICAL_SPEC_CASES", value);

        expect(statisticalCases(1000)).toBe(Number(value));
        expect(statisticalCases(1000)).toBeLessThan(1000);
    });

    it("keeps a case count set before it, for a measuring run", () => {
        const { value } = printAfterLoading("libs/shared", "process.env.STATISTICAL_SPEC_CASES", {
            ...process.env,
            STATISTICAL_SPEC_CASES: "7",
        });

        expect(value).toBe("7");
    });
});

import { existsSync, realpathSync } from "node:fs";
import { dirname } from "node:path";
import { cwd, env } from "node:process";
import { fileURLToPath } from "node:url";

// `yarn test:mutation` runs in the calling workspace's directory, and Stryker resolves every path from there.
function workspaceVitestConfig() {
    // Beside a vitest.config.ts with a browser project, which the runner does not support.
    const configFile = existsSync("vitest.unit.config.ts")
        ? "vitest.unit.config.ts"
        : "vitest.config.ts";
    const repoRoot = realpathSync(dirname(fileURLToPath(import.meta.url)));
    if (realpathSync(cwd()) === repoRoot || !existsSync(configFile)) {
        throw new Error(
            "Run `corepack yarn test:mutation` from a workspace directory that has a Vitest config, e.g. `cd libs/modeler-core`.",
        );
    }
    return configFile;
}

// A statistical spec runs for every mutant it covers, so it takes this many of its seeded cases
// (`statisticalCases` in vitest.shared.ts); the test runner processes Stryker forks inherit it.
env.STATISTICAL_SPEC_CASES ??= "50";

export default {
    testRunner: "vitest",
    // A getter, so the targets job reads `mutate` from any directory.
    get vitest() {
        return { configFile: workspaceVitestConfig(), related: true };
    },
    mutate: ["src/**/domain/**/*.ts", "!src/**/*.{spec,test}.ts"],
    // The merge library's first run with per-test coverage outlasted the 5-minute default.
    dryRunTimeoutMinutes: 20,
    // A workspace's vitest.config.ts imports ../../vitest.shared, which a sandbox copy cannot reach.
    inPlace: true,
    // Module-level tables (e.g. scriptApi.ts) would rerun every spec for each static mutant.
    ignoreStatic: true,
    incremental: true,
    incrementalFile: "reports/mutation/incremental.json",
    reporters: ["clear-text", "progress", "html", "json"],
    htmlReporter: { fileName: "reports/mutation/index.html" },
    jsonReporter: { fileName: "reports/mutation/mutation.json" },
    thresholds: { high: 80, low: 60, break: null },
};

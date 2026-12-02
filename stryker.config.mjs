import { existsSync } from "node:fs";

// `yarn test:mutation` runs in the calling workspace's directory, and Stryker resolves every path from there.
export default {
    testRunner: "vitest",
    vitest: {
        // Beside a vitest.config.ts with a browser project, which the runner does not support.
        configFile: existsSync("vitest.unit.config.ts")
            ? "vitest.unit.config.ts"
            : "vitest.config.ts",
        related: true,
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

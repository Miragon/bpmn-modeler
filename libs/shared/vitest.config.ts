import { defineConfig } from "vitest/config";

import { coveragePreset, workspaceAliases } from "../../vitest.shared";

export default defineConfig({
    resolve: { alias: workspaceAliases },
    test: {
        name: "shared",
        environment: "node",
        // Instrumented by Stryker on a CI runner, a diff past the line bound and a linear-time check
        // outlast the 5 s default. The specs are synchronous, so no limit would stop a hang here.
        testTimeout: 60_000,
        include: ["src/**/*.{spec,test}.{ts,tsx}"],
        coverage: {
            ...coveragePreset(__dirname),
            thresholds: { statements: 97, branches: 92, functions: 98, lines: 99 },
        },
    },
});

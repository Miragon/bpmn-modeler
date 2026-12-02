import { defineConfig } from "vitest/config";

import { coveragePreset, workspaceAliases } from "../../vitest.shared";

export default defineConfig({
    resolve: { alias: workspaceAliases },
    test: {
        name: "editor-chrome",
        environment: "node",
        include: ["src/**/*.{spec,test}.{ts,tsx}"],
        coverage: {
            ...coveragePreset(__dirname, {
                // DEV-only i18n harvest harness; no shipped build wires it in.
                exclude: ["src/diagnostics/adapter/in/harvestRecorder.ts"],
            }),
            thresholds: { statements: 98, branches: 94, functions: 96, lines: 98 },
        },
    },
});

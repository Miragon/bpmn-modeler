import { defineConfig } from "vitest/config";

import { coveragePreset } from "../../vitest.shared";

// One run over both projects, so the jsdom and Chromium coverage merge into one report.
export default defineConfig({
    test: {
        projects: ["./vitest.unit.config.ts", "./vitest.browser.config.ts"],
        coverage: {
            // Entries, wiring and the canvases around the modelers run in Chromium: test/e2e.
            ...coveragePreset(__dirname, {
                exclude: ["src/*.ts", "src/composition/**", "src/adapter/out/*Canvas.ts"],
            }),
            thresholds: { statements: 95, branches: 90, functions: 95, lines: 95 },
        },
    },
});

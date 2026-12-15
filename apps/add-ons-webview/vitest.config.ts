import { defineConfig } from "vitest/config";

import { coveragePreset } from "../../vitest.shared";

// One run over both projects, so the jsdom and Chromium coverage merge into one report.
export default defineConfig({
    test: {
        projects: ["./vitest.unit.config.ts", "./vitest.browser.config.ts"],
        coverage: {
            // Import-time entry wiring; bootstrap.ts carries the logic.
            ...coveragePreset(__dirname, { exclude: ["src/main.ts"] }),
            thresholds: { statements: 95, branches: 88, functions: 96, lines: 96 },
        },
    },
});

import { defineConfig } from "vitest/config";

import { coveragePreset } from "../../vitest.shared";

// One run over both projects, so the jsdom and Chromium coverage merge into one report.
export default defineConfig({
    test: {
        projects: ["./vitest.unit.config.ts", "./vitest.browser.config.ts"],
        coverage: {
            // Import-time entry wiring and a re-export barrel without logic of their own.
            ...coveragePreset(__dirname, {
                exclude: ["src/main.ts", "src/templateEditorMain.ts", "src/index.ts"],
            }),
            thresholds: { statements: 93, branches: 91, functions: 92, lines: 95 },
        },
    },
});

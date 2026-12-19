import { defineConfig } from "vitest/config";

import { coveragePreset, workspaceAliases } from "../../vitest.shared";

export default defineConfig({
    resolve: { alias: workspaceAliases },
    test: {
        name: "standalone-extension",
        environment: "jsdom",
        include: ["src/**/*.{spec,test}.{ts,tsx}"],
        // Theia's ES modules import their CSS, which Node cannot load; Vite stubs it.
        server: { deps: { inline: [/[\\/]@theia[\\/]/] } },
        coverage: {
            ...coveragePreset(__dirname),
            thresholds: { statements: 81, branches: 70, functions: 87, lines: 82 },
        },
    },
});

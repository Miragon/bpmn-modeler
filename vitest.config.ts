import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        projects: [
            "apps/*/vitest.config.ts",
            "libs/*/vitest.config.ts",
            "packages/*/vitest.config.ts",
            "tools/*/vitest.config.ts",
            // Each an aggregator of the two projects after it, which nest no further.
            "!apps/add-ons-webview/vitest.config.ts",
            "apps/add-ons-webview/vitest.unit.config.ts",
            "apps/add-ons-webview/vitest.browser.config.ts",
            "!apps/bpmn-webview/vitest.config.ts",
            "apps/bpmn-webview/vitest.unit.config.ts",
            "apps/bpmn-webview/vitest.browser.config.ts",
            "!apps/deployment-webview/vitest.config.ts",
            "apps/deployment-webview/vitest.unit.config.ts",
            "apps/deployment-webview/vitest.browser.config.ts",
            "!apps/orca-plugin/vitest.config.ts",
            "apps/orca-plugin/vitest.unit.config.ts",
            "apps/orca-plugin/vitest.browser.config.ts",
            "!packages/bpmn-modeler/vitest.config.ts",
            "packages/bpmn-modeler/vitest.unit.config.ts",
            "packages/bpmn-modeler/vitest.browser.config.ts",
            "!packages/dmn-modeler/vitest.config.ts",
            "packages/dmn-modeler/vitest.unit.config.ts",
            "packages/dmn-modeler/vitest.browser.config.ts",
        ],
        // Coverage options are root-only in a multi-project run, so the
        // per-workspace include/thresholds never apply here; `test:coverage`
        // runs each workspace on its own instead. Kept apart from coverage/<dir>
        // so `--coverage` here does not wipe those reports.
        coverage: {
            provider: "v8",
            reportsDirectory: "./coverage/root",
        },
    },
});

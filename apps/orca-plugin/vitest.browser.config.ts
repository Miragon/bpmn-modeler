import { defineConfig } from "vitest/config";
import { playwright } from "@vitest/browser-playwright";

import { modelerBundlePreset } from "../../vite.shared";
import { bpmnModelerTestAliases } from "../../packages/bpmn-modeler/vitest.aliases";

// The modeler's own browser setup: the specs here build the real Implement surface in Chromium.
export default defineConfig({
    oxc: { jsx: { development: false } },
    optimizeDeps: {
        rolldownOptions: { transform: { jsx: { development: false } } },
        include: [
            "bpmn-js/lib/features/modeling/behavior",
            "bpmn-js-token-simulation/lib/simulator/behaviors",
            "bpmn-js-token-simulation/lib/animation/behaviors",
            "bpmn-js-token-simulation/lib/simulation-support",
        ],
    },
    resolve: { alias: bpmnModelerTestAliases, dedupe: modelerBundlePreset.resolve.dedupe },
    test: {
        name: "orca-plugin-browser",
        include: ["src/**/*.browser.spec.ts"],
        server: { deps: { inline: [/@miragon\/bpmnlint-plugin-rules/] } },
        browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: "chromium" }],
        },
    },
});

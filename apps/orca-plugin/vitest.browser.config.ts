import { defineConfig, mergeConfig } from "vitest/config";

import { bpmnModelerBrowserPreset } from "../../packages/bpmn-modeler/vitest.aliases";

// The specs here build the real Implement surface in Chromium.
export default mergeConfig(
    bpmnModelerBrowserPreset,
    defineConfig({ test: { name: "orca-plugin-browser" } }),
);

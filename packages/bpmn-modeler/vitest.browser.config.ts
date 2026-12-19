import { defineConfig, mergeConfig } from "vitest/config";

import { bpmnModelerBrowserPreset } from "./vitest.aliases";

/**
 * Second project for the modeler package: the view-state contract (delayed
 * initial fit, hidden-then-visible restore, selection clearing) only reproduces
 * against a real bpmn-js canvas and a real ResizeObserver, which jsdom lacks.
 */
export default mergeConfig(
    bpmnModelerBrowserPreset,
    defineConfig({ test: { name: "bpmn-modeler-browser" } }),
);

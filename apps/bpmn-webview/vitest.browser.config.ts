import { defineConfig, mergeConfig } from "vitest/config";

import { bpmnModelerBrowserPreset } from "../../packages/bpmn-modeler/vitest.aliases";
import { modelerBundlePreset } from "../../vite.shared";

/**
 * Second project for the webview: its real bootstrap against an emulated
 * extension host, driven with real pointer events. Document sync timing,
 * dragging and re-imports need a real canvas, which jsdom lacks.
 */
export default mergeConfig(
    bpmnModelerBrowserPreset,
    defineConfig({
        resolve: { alias: modelerBundlePreset.resolve.alias },
        test: {
            name: "bpmn-webview-browser",
            // The editor page lays out the canvas beside the properties panel;
            // Vitest's default phone-sized viewport leaves the canvas a sliver.
            browser: { viewport: { width: 1280, height: 800 } },
        },
    }),
);

import { resolve } from "node:path";
import { playwright } from "@vitest/browser-playwright";
import type { Alias } from "vite";
import type { ViteUserConfig } from "vitest/config";

import { modelerBundlePreset } from "../../vite.shared";
import { workspaceAliases } from "../../vitest.shared";

export const bpmnModelerTestAliases: Alias[] = [
    // The minimap's CJS build wraps diagram-js's ESM `IdGenerator` in an
    // interop that leaves it non-constructible under Vitest's runner; the
    // ESM build imports it natively, so specs standing up a real viewer
    // resolve that one instead (the lib build already picks `module` over `main`).
    {
        find: /^diagram-js-minimap$/,
        replacement: resolve(__dirname, "../../node_modules/diagram-js-minimap/dist/index.esm.js"),
    },
    ...workspaceAliases,
];

/**
 * Chromium setup for every project that stands up a real modeler: its include
 * list follows the modeler's dependency graph, so all such projects share it.
 */
export const bpmnModelerBrowserPreset: ViteUserConfig = {
    oxc: { jsx: { development: false } },
    // The viewer statically imports the neutral properties panel, whose forked
    // `.tsx` files carry a `@jsxImportSource @bpmn-io/properties-panel/preact`
    // pragma. That package ships only a `jsx-runtime` folder (no dev variant),
    // so the browser dep pre-bundler must also emit the production runtime — the
    // oxc flag above only governs Vitest's own transform, not esbuild's scan.
    optimizeDeps: {
        rolldownOptions: { transform: { jsx: { development: false } } },
        // Deep imports found mid-run re-optimise the deps and fail that run's specs.
        include: [
            "bpmn-js/lib/features/modeling/behavior",
            "bpmn-js-token-simulation/lib/simulator/behaviors",
            "bpmn-js-token-simulation/lib/animation/behaviors",
            "bpmn-js-token-simulation/lib/simulation-support",
        ],
    },
    // Standing up the full modeler pulls in the FEEL editor; without deduping
    // these singletons the runner loads two @codemirror/state copies and their
    // instanceof checks break ("Unrecognized extension value").
    resolve: {
        alias: bpmnModelerTestAliases,
        dedupe: modelerBundlePreset.resolve.dedupe,
    },
    test: {
        include: ["src/**/*.browser.spec.ts"],
        server: { deps: { inline: [/@miragon\/bpmnlint-plugin-rules/] } },
        browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: "chromium" }],
        },
    },
};

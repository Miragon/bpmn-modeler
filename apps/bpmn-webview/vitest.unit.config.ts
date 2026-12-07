import { defineConfig } from "vitest/config";

import { modelerBundlePreset } from "../../vite.shared";
import { workspaceAliases } from "../../vitest.shared";

export default defineConfig({
    resolve: {
        alias: [...workspaceAliases, ...modelerBundlePreset.resolve.alias],
    },
    test: {
        name: "bpmn-webview",
        environment: "jsdom",
        include: ["src/**/*.{spec,test}.{ts,tsx}"],
        exclude: ["src/**/*.browser.spec.ts", "node_modules/**", "dist/**"],
        // The rules plugin ships pure ESM with a subpath `exports` map Vitest's
        // default externalisation mishandles; inline it so the in-page linter
        // specs import it the same way the bundle does (mirrors modeler-core).
        server: { deps: { inline: [/@miragon\/bpmnlint-plugin-rules/] } },
    },
});

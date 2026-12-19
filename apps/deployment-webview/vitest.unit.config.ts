import { defineConfig } from "vitest/config";

import { workspaceAliases } from "../../vitest.shared";

export default defineConfig({
    resolve: { alias: workspaceAliases },
    test: {
        name: "deployment-webview",
        environment: "jsdom",
        include: ["src/**/*.{spec,test}.{ts,tsx}"],
        exclude: ["src/**/*.browser.spec.ts", "node_modules/**", "dist/**"],
    },
});

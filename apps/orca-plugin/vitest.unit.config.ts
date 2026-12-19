import { defineConfig } from "vitest/config";

import { workspaceAliases } from "../../vitest.shared";

export default defineConfig({
    resolve: { alias: workspaceAliases },
    test: {
        name: "orca-plugin",
        environment: "jsdom",
        include: ["src/**/*.spec.ts"],
        exclude: ["src/**/*.browser.spec.ts"],
    },
});

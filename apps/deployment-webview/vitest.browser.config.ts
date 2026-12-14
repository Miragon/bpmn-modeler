import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

import { workspaceAliases } from "../../vitest.shared";

// Second project: the browser's own text undo, which jsdom lacks, on the page's real bootstrap.
export default defineConfig({
    resolve: { alias: workspaceAliases },
    test: {
        name: "deployment-webview-browser",
        include: ["src/**/*.browser.spec.ts"],
        browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: "chromium" }],
            screenshotFailures: false,
        },
    },
});

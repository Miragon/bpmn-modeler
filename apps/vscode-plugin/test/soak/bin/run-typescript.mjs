// Vite's runner resolves the extensionless imports and `@miragon/*` aliases that Node's type stripping cannot.
import { fileURLToPath, URL } from "node:url";
import { loadConfigFromFile, runnerImport } from "vite";

const workspaceDir = fileURLToPath(new URL("../../../", import.meta.url));

export async function importComposition(file) {
    const workspaceConfig = await loadConfigFromFile(
        { command: "serve", mode: "production" },
        `${workspaceDir}vitest.config.ts`,
        workspaceDir,
        "silent",
    );
    const { module } = await runnerImport(
        fileURLToPath(new URL(`../composition/${file}`, import.meta.url)),
        {
            root: workspaceDir,
            resolve: { alias: workspaceConfig?.config.resolve?.alias },
            logLevel: "error",
        },
    );
    return module;
}

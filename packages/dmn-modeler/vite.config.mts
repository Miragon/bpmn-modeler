import { defineConfig } from "vite";
import { readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import tsconfigPaths from "vite-tsconfig-paths";
import dts from "unplugin-dts/vite";

import { declarationRollupOptions } from "../../.github/scripts/published-declarations.mjs";

// Private workspace libraries must be inlined because consumers cannot install them; check-dts reads the same list.
const inlinedLibraries = JSON.parse(
    readFileSync(new URL("./inlined-libraries.json", import.meta.url), "utf8"),
) as { name: string; sourceRoot: string }[];
const INLINED_LIBS = inlinedLibraries.map(({ name }) => name);

function isInlined(id: string): boolean {
    return INLINED_LIBS.some((name) => id === name || id.startsWith(`${name}/`));
}

function isExternal(id: string): boolean {
    if (id.startsWith(".") || isAbsolute(id)) return false;
    if (id.endsWith(".css")) return false;
    if (isInlined(id)) return false;
    // Inline transform helpers to avoid exposing a build-tool dependency.
    if (id === "@oxc-project/runtime" || id.startsWith("@oxc-project/runtime/")) return false;
    return true;
}

export default defineConfig({
    root: __dirname,
    cacheDir: "../../node_modules/.vite/dmn-modeler",
    plugins: [
        tsconfigPaths(),
        dts(
            declarationRollupOptions({
                packageRoot: __dirname,
                entryDeclarations: [resolve(__dirname, "dist/index.d.ts")],
                inlinedLibraries,
            }),
        ),
    ],
    build: {
        target: "es2021",
        cssCodeSplit: false,
        commonjsOptions: { transformMixedEsModules: true },
        chunkSizeWarningLimit: 1200,
        lib: {
            entry: {
                index: resolve(__dirname, "src/index.ts"),
            },
            formats: ["es"],
            cssFileName: "dmn-modeler",
        },
        rollupOptions: {
            external: isExternal,
            output: {
                entryFileNames: "[name].js",
                chunkFileNames: "chunks/[name]-[hash].js",
                assetFileNames: "[name].[ext]",
            },
        },
    },
    define: {
        "process.env.NODE_ENV": JSON.stringify(process.env.NODE_ENV),
    },
});

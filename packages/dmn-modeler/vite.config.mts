import { defineConfig } from "vite";
import { readFileSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import ts from "typescript";
import tsconfigPaths from "vite-tsconfig-paths";
import dts from "unplugin-dts/vite";

import {
    emittedDeclarationPaths,
    withoutAmbientModules,
} from "../../.github/scripts/published-declarations.mjs";

// Private workspace libraries must be inlined because consumers cannot install them; check-dts reads the same list.
const inlinedLibraries = JSON.parse(
    readFileSync(new URL("./inlined-libraries.json", import.meta.url), "utf8"),
) as { name: string; sourceRoot: string }[];
const INLINED_LIBS = inlinedLibraries.map(({ name }) => name);

const OUT_DIR = resolve(__dirname, "dist");
// Pinned so that the emitted declarations of an inlined library land where `paths` points.
const DECLARATION_ENTRY_ROOT = resolve(__dirname, "../..");
const ENTRY_DECLARATION = resolve(OUT_DIR, "index.d.ts");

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
        dts({
            // tsconfig.lib.json roots the inlined libraries' sources: tsc emits declarations only for
            // root files and the modules the bundle loads, and a type-only module is neither.
            tsconfigPath: "./tsconfig.lib.json",
            entryRoot: DECLARATION_ENTRY_ROOT,
            // API Extractor needs package specifiers to resolve and inline bundledPackages.
            pathsToAliases: false,
            beforeWriteFile: (filePath, content) =>
                resolve(filePath) === ENTRY_DECLARATION
                    ? { content: withoutAmbientModules(content) }
                    : undefined,
            bundleTypes: {
                bundledPackages: INLINED_LIBS,
                extractorConfig: {
                    compiler: {
                        overrideTsconfig: {
                            compilerOptions: {
                                paths: emittedDeclarationPaths({
                                    tsconfigPath: resolve(__dirname, "tsconfig.lib.json"),
                                    packageRoot: __dirname,
                                    outDir: OUT_DIR,
                                    entryRoot: DECLARATION_ENTRY_ROOT,
                                    inlinedLibraries,
                                }),
                            },
                        },
                    },
                },
                invokeOptions: {
                    // The compatibility package re-exports the API but carries no standard libraries.
                    typescriptCompilerFolder: dirname(dirname(ts.getDefaultLibFilePath({}))),
                },
            },
        }),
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

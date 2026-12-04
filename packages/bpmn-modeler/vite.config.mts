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
import { modelerBundlePreset } from "../../vite.shared";
import editorSheetOrder from "./scripts/editorSheetOrder.mjs";
import { featureReachCheck } from "./scripts/check-feature-reach.mjs";
import { distName, PUBLISHED_ENTRIES, sourcePath } from "./scripts/publishedEntries.mjs";

// Share the inventory with the peer guard to keep bundled libraries and runtime requirements aligned.
const inlinedLibraries = JSON.parse(
    readFileSync(new URL("./inlined-libraries.json", import.meta.url), "utf8"),
) as { name: string; sourceRoot: string }[];
const INLINED_LIBS = inlinedLibraries.map(({ name }) => name);

const OUT_DIR = resolve(__dirname, "dist");
// Pinned so that the emitted declarations of an inlined library land where `paths` points.
const DECLARATION_ENTRY_ROOT = resolve(__dirname, "../..");
const ENTRY_DECLARATIONS = new Set(
    PUBLISHED_ENTRIES.map((subpath) => resolve(OUT_DIR, `${distName(subpath)}.d.ts`)),
);

// Bundle descriptors as JavaScript so Node consumers do not need JSON import attributes.
const INLINED_DESCRIPTOR_JSON = new Set([
    "camunda-bpmn-moddle/resources/camunda.json",
    "zeebe-bpmn-moddle/resources/zeebe.json",
]);

function isInlined(id: string): boolean {
    return INLINED_LIBS.some((name) => id === name || id.startsWith(`${name}/`));
}

function isExternal(id: string): boolean {
    if (id.startsWith(".") || isAbsolute(id)) return false;
    if (id.endsWith(".css")) return false;
    if (isInlined(id)) return false;
    if (INLINED_DESCRIPTOR_JSON.has(id)) return false;
    // Consumers must not need a dependency on Vite's transform runtime.
    if (id === "@oxc-project/runtime" || id.startsWith("@oxc-project/runtime/")) return false;
    return true;
}

export default defineConfig({
    root: __dirname,
    cacheDir: "../../node_modules/.vite/bpmn-modeler",
    plugins: [
        editorSheetOrder({ rootEntry: resolve(__dirname, "src/index.ts") }),
        tsconfigPaths(),
        featureReachCheck(),
        dts({
            // tsconfig.lib.json roots the inlined libraries' sources: tsc emits declarations only for
            // root files and the modules the bundle loads, and a type-only module is neither.
            tsconfigPath: "./tsconfig.lib.json",
            entryRoot: DECLARATION_ENTRY_ROOT,
            // Preserve package specifiers so API Extractor can resolve and inline bundled declarations.
            pathsToAliases: false,
            beforeWriteFile: (filePath, content) =>
                ENTRY_DECLARATIONS.has(resolve(filePath))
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
    ...modelerBundlePreset,
    build: {
        target: "es2021",
        // Viewer, design, and mode CSS are built separately to avoid merging them into the editor sheet.
        cssCodeSplit: false,
        commonjsOptions: { transformMixedEsModules: true },
        chunkSizeWarningLimit: 1200,
        lib: {
            entry: Object.fromEntries(
                PUBLISHED_ENTRIES.map((subpath) => [
                    distName(subpath),
                    resolve(__dirname, sourcePath(subpath)),
                ]),
            ),
            formats: ["es"],
            cssFileName: "bpmn-modeler",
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

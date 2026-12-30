import { defineConfig } from "vite";
import { readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import tsconfigPaths from "vite-tsconfig-paths";
import dts from "unplugin-dts/vite";

import { declarationRollupOptions } from "../../.github/scripts/published-declarations.mjs";
import { modelerBundlePreset } from "../../vite.shared";
import editorSheetOrder from "./scripts/editorSheetOrder.mjs";
import { designPureCheck } from "./scripts/check-design-pure-entry.mjs";
import { featureReachCheck } from "./scripts/check-feature-reach.mjs";
import { lintFreeCheck } from "./scripts/check-lint-free-entry.mjs";
import { modePureCheck } from "./scripts/check-mode-pure-entry.mjs";
import { pluginsFreeCheck } from "./scripts/check-plugins-free-entry.mjs";
import { distName, PUBLISHED_ENTRIES, sourcePath } from "./scripts/publishedEntries.mjs";

// Share the inventory with the peer guard to keep bundled libraries and runtime requirements aligned.
const inlinedLibraries = JSON.parse(
    readFileSync(new URL("./inlined-libraries.json", import.meta.url), "utf8"),
) as { name: string; sourceRoot: string }[];
const INLINED_LIBS = inlinedLibraries.map(({ name }) => name);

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
        lintFreeCheck(),
        designPureCheck(),
        modePureCheck(),
        pluginsFreeCheck(),
        dts(
            declarationRollupOptions({
                packageRoot: __dirname,
                entryDeclarations: PUBLISHED_ENTRIES.map((subpath) =>
                    resolve(__dirname, "dist", `${distName(subpath)}.d.ts`),
                ),
                inlinedLibraries,
            }),
        ),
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

import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";

import {
    gateDarkPaint,
    HOST_CSS_TARGET,
    modelerBundlePreset,
    noPrefixedIsInCss,
} from "../../vite.shared";
import { droppedFeaturesCheck } from "./scripts/check-dropped-features.mjs";

/**
 * Orca's `plugin check` warns on any `eval`/`Function(` call in an editor's code,
 * and the smoke test fails on a warning. None of these runs in the editor; each
 * patch fails the build once its upstream text moved or no module matches it any
 * more, so a bump or a dropped library gets looked at.
 */
const EVAL_FREE_PATCHES = [
    {
        module: /\/lodash\/_root\.js$/,
        find: "Function('return this')()",
        replace: "globalThis",
    },
    {
        // dom-iterator's string selectors, which dmn-js never passes.
        module: /\/selection-ranges\/dist\/index\.js$/,
        find: "return new Function('node', 'Object.freeze(node); return ' + props(expr, 'node.'));",
        replace: "throw new Error('string selectors are not supported');",
    },
];

function evalFree(): Plugin {
    const applied = new Set<(typeof EVAL_FREE_PATCHES)[number]>();
    return {
        name: "orca-eval-free",
        enforce: "pre",
        buildEnd(error) {
            if (error) return;
            const unused = EVAL_FREE_PATCHES.filter((patch) => !applied.has(patch));
            if (unused.length > 0) {
                this.error(
                    `no module matched ${unused.map(({ module }) => module).join(", ")}: drop the patch`,
                );
            }
        },
        transform(code, id) {
            const patch = EVAL_FREE_PATCHES.find(({ module }) => module.test(id));
            if (!patch) return null;
            applied.add(patch);
            if (!code.includes(patch.find)) {
                throw new Error(`${id} no longer holds "${patch.find}": review the patch`);
            }
            return { code: code.replace(patch.find, patch.replace), map: null };
        },
    };
}

/**
 * The bpmn and dmn icon fonts also declare EOT and SVG fonts for old browsers. Chromium loads
 * only their WOFF, and Orca's plugin directory refuses EOT files, so those rules are dropped.
 * Geist's variable fonts declare `woff2-variations`, which stays.
 */
function webFontsOnly() {
    return {
        postcssPlugin: "orca-web-fonts-only",
        AtRule: {
            "font-face"(rule: { toString(): string; remove(): void }) {
                if (!/format\(['"]?woff2?(-variations)?['"]?\)/.test(rule.toString()))
                    rule.remove();
            },
        },
    };
}

/**
 * Both editor pages in one build, so the code they share ships once, in `editor/shared/`:
 * unminified, so readable without sourcemaps, and without the libraries' comments.
 */
export default defineConfig({
    root: __dirname,
    // Chunks resolve against import.meta.url inside Orca's plugin frame.
    base: "./",
    cacheDir: "../../node_modules/.vite/orca-plugin",
    plugins: [tsconfigPaths(), evalFree(), droppedFeaturesCheck(), noPrefixedIsInCss()],
    css: { postcss: { plugins: [webFontsOnly(), gateDarkPaint()] } },
    ...modelerBundlePreset,
    build: {
        target: "es2021",
        cssTarget: HOST_CSS_TARGET,
        minify: false,
        sourcemap: false,
        commonjsOptions: { transformMixedEsModules: true },
        chunkSizeWarningLimit: 10_000,
        outDir: "plugin",
        emptyOutDir: true,
        rollupOptions: {
            input: {
                bpmn: resolve(__dirname, "editor/bpmn/index.html"),
                dmn: resolve(__dirname, "editor/dmn/index.html"),
            },
            output: {
                entryFileNames: "editor/[name]/main.js",
                comments: { legal: true, annotation: false, jsdoc: false },
                chunkFileNames: "editor/shared/[name]-[hash].js",
                assetFileNames: "editor/shared/[name]-[hash][extname]",
            },
        },
    },
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
});

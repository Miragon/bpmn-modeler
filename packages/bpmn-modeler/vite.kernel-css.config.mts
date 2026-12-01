import { defineConfig } from "vite";
import { resolve } from "node:path";

// The kernel sheet is built on its own for one setting: `base: "./"` makes the bpmn font's
// `url()`s relative to the sheet. The viewer build writes them root-relative (`/bpmn.eot`), which
// a client's bundler cannot resolve.
export default defineConfig({
    root: __dirname,
    base: "./",
    cacheDir: "../../node_modules/.vite/bpmn-modeler-kernel-css",
    build: {
        target: "es2021",
        outDir: "dist",
        emptyOutDir: false,
        cssCodeSplit: true,
        rollupOptions: {
            input: { kernel: resolve(__dirname, "src/styles/kernel.css") },
            output: {
                assetFileNames: "[name].[ext]",
            },
        },
    },
});

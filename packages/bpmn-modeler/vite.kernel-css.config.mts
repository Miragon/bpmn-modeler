import { defineConfig } from "vite";
import { resolve } from "node:path";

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

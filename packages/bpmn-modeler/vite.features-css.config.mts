import { defineConfig, type Plugin } from "vite";
import { readdirSync } from "node:fs";
import { basename, resolve } from "node:path";

const FEATURE_SHEETS_DIR = resolve(__dirname, "src/styles/features");

const featureNames = readdirSync(FEATURE_SHEETS_DIR)
    .filter((fileName) => fileName.endsWith(".css"))
    .map((fileName) => basename(fileName, ".css"));

const outputFileName = (featureName: string) => `features/${featureName}.css`;

// The bundler emits one file for sheets with equal content, such as a feature and its readonly
// variant; each subpath still needs its own file. This build shares dist/ with the others and
// does not empty it, so anything emitted outside features/*.css would overwrite their output.
function oneFilePerFeatureSheet(): Plugin {
    return {
        name: "one-file-per-feature-sheet",
        enforce: "post",
        generateBundle(_options, bundle) {
            const emitted = new Set(Object.keys(bundle));
            for (const output of Object.values(bundle)) {
                if (output.type !== "asset") continue;
                for (const name of output.names) {
                    const fileName = `features/${name}`;
                    if (!emitted.has(fileName)) {
                        this.emitFile({ type: "asset", fileName, source: output.source });
                        emitted.add(fileName);
                    }
                }
            }
            const expected = new Set(featureNames.map(outputFileName));
            const strayFiles = [...emitted].filter((fileName) => !expected.has(fileName));
            const missingFiles = [...expected].filter((fileName) => !emitted.has(fileName));
            if (strayFiles.length > 0 || missingFiles.length > 0) {
                this.error(
                    `The feature sheet build must emit exactly features/<feature>.css per source sheet; ` +
                        `stray: [${strayFiles.join(", ")}], missing: [${missingFiles.join(", ")}]`,
                );
            }
        },
    };
}

export default defineConfig({
    root: __dirname,
    base: "./",
    // Vite copies public/ straight to disk, outside the bundle the guard checks.
    publicDir: false,
    cacheDir: "../../node_modules/.vite/bpmn-modeler-features-css",
    plugins: [oneFilePerFeatureSheet()],
    build: {
        target: "es2021",
        outDir: "dist",
        emptyOutDir: false,
        cssCodeSplit: true,
        rollupOptions: {
            input: Object.fromEntries(
                featureNames.map((featureName) => [
                    featureName,
                    resolve(FEATURE_SHEETS_DIR, `${featureName}.css`),
                ]),
            ),
            output: {
                assetFileNames: "features/[name].[ext]",
            },
        },
    },
});

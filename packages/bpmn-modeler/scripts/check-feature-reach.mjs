// A client that imports one `/features/<x>` subpath must ship only that feature and the kernel it
// meets on. This fails the lib build when a feature entry, through any chunk it imports statically
// or lazily, holds a package module outside kernel/ and the folder of the factory the entry imports.
// It reads the chunks' module ids, since Rolldown leaves the `// src/…` comment out of some one-module chunks.
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { distName, factoryFileOf, PUBLISHED_ENTRIES } from "./publishedEntries.mjs";

const SOURCE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../src");
const FEATURE_SUBPATH = "./features/";
const KERNEL_FOLDER = "kernel";

export const FEATURE_ENTRY_FILES = PUBLISHED_ENTRIES.filter((subpath) =>
    subpath.startsWith(FEATURE_SUBPATH),
).map((subpath) => `${distName(subpath)}.js`);

const posix = (path) => path.split(sep).join("/");

function packagePathOf(moduleId, sourceDir) {
    const prefix = `${posix(sourceDir)}/`;
    const id = posix(moduleId).split("?")[0];
    return id.startsWith(prefix) ? id.slice(prefix.length) : undefined;
}

function topFolder(path) {
    const slash = path.indexOf("/");
    return slash === -1 ? undefined : path.slice(0, slash);
}

function reachableChunks(chunksByFile, entryFile) {
    const reached = new Set();
    const pending = [entryFile];
    for (let file = pending.pop(); file !== undefined; file = pending.pop()) {
        const chunk = chunksByFile.get(file);
        if (chunk === undefined || reached.has(chunk)) continue;
        reached.add(chunk);
        pending.push(...chunk.imports, ...chunk.dynamicImports);
    }
    return [...reached];
}

/**
 * Each feature entry's reach outside kernel/ and its factory's folder, which the entry module
 * imports. `importsOf` lists the module ids a module imports, statically or lazily.
 */
export function featureReachViolations(chunks, { importsOf, sourceDir = SOURCE_DIR }) {
    const chunksByFile = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
    return FEATURE_ENTRY_FILES.flatMap((entryFile) => {
        const entryModule = chunksByFile.get(entryFile)?.facadeModuleId;
        if (!entryModule) {
            return [`${entryFile} is not an entry chunk of the build; update this check's signal`];
        }
        const entryPath = packagePathOf(entryModule, sourceDir);
        const factorySuffix = `/adapter/in/${factoryFileOf(entryFile)}`;
        const factory = importsOf(entryModule)
            .map((id) => packagePathOf(id, sourceDir))
            .find((path) => path?.endsWith(factorySuffix));
        if (factory === undefined) {
            return [`${entryFile} imports no factory */adapter/in/${factoryFileOf(entryFile)}`];
        }
        const ownFolder = topFolder(factory);
        const isOwnCode = (path) =>
            path === entryPath ||
            topFolder(path) === KERNEL_FOLDER ||
            topFolder(path) === ownFolder;
        return reachableChunks(chunksByFile, entryFile).flatMap((chunk) =>
            chunk.moduleIds
                .map((id) => packagePathOf(id, sourceDir))
                .filter((path) => path !== undefined && !isOwnCode(path))
                .map((path) => `${entryFile} → src/${path} (in ${chunk.fileName})`),
        );
    });
}

export function featureReachCheck() {
    return {
        name: "feature-reach",
        apply: "build",
        generateBundle(_options, bundle) {
            const chunks = Object.values(bundle).filter((output) => output.type === "chunk");
            const importsOf = (id) => {
                const info = this.getModuleInfo(id);
                return [...(info?.importedIds ?? []), ...(info?.dynamicallyImportedIds ?? [])];
            };
            const violations = featureReachViolations(chunks, { importsOf });
            if (violations.length > 0) {
                this.error(
                    `a feature entry reaches package code outside kernel/ and its own folder:\n  ` +
                        violations.join("\n  "),
                );
            }
        },
    };
}

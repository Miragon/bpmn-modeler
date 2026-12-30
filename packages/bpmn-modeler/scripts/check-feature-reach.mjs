// A client that imports one `/features/<x>` subpath must ship only that feature and the kernel it
// meets on. This fails the lib build when a feature entry, through any chunk it imports statically
// or lazily, holds a package module outside kernel/ and the folder of the factory the entry imports.
// Where that folder holds other entries' factories (engines/ holds camunda7's and camunda8's), those
// factory modules and their `*Accessor.ts` siblings fail it too; the folder's other modules pass,
// even ones only a sibling factory imports, as in the source rule.
import {
    chunkCheck,
    missingEntry,
    packagePathOf,
    reachableChunks,
    SOURCE_DIR,
} from "./chunkReach.mjs";
import { accessorFileOf, distName, factoryFileOf, PUBLISHED_ENTRIES } from "./publishedEntries.mjs";

const FEATURE_SUBPATH = "./features/";
const KERNEL_FOLDER = "kernel";

export const FEATURE_ENTRY_FILES = PUBLISHED_ENTRIES.filter((subpath) =>
    subpath.startsWith(FEATURE_SUBPATH),
).map((subpath) => `${distName(subpath)}.js`);

function topFolder(path) {
    const slash = path.indexOf("/");
    return slash === -1 ? undefined : path.slice(0, slash);
}

function factoryOf(entryFile, chunksByFile, importsOf, sourceDir) {
    const entryModule = chunksByFile.get(entryFile)?.facadeModuleId;
    if (!entryModule) {
        return { problem: missingEntry(entryFile) };
    }
    const factorySuffix = `/adapter/in/${factoryFileOf(entryFile)}`;
    const factory = importsOf(entryModule)
        .map((id) => packagePathOf(id, sourceDir))
        .find((path) => path?.endsWith(factorySuffix));
    if (factory === undefined) {
        return {
            problem: `${entryFile} imports no factory */adapter/in/${factoryFileOf(entryFile)}`,
        };
    }
    return { entryPath: packagePathOf(entryModule, sourceDir), factory };
}

const isFactoryOrAccessorOf = (factory) => (path) =>
    path === factory ||
    (topFolder(path) === topFolder(factory) &&
        path.slice(path.lastIndexOf("/") + 1) === accessorFileOf(factory));

/**
 * Each feature entry's reach outside kernel/ and its factory's folder, which the entry module
 * imports, plus the factories and accessors of the other entries whose factory shares that folder.
 * `importsOf` lists the module ids a module imports, statically or lazily.
 */
export function featureReachViolations(chunks, { importsOf, sourceDir = SOURCE_DIR }) {
    const chunksByFile = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
    const resolvedEntries = FEATURE_ENTRY_FILES.map((entryFile) => ({
        entryFile,
        ...factoryOf(entryFile, chunksByFile, importsOf, sourceDir),
    }));
    return resolvedEntries.flatMap(({ entryFile, problem, entryPath, factory }) => {
        if (problem !== undefined) return [problem];
        const ownFolder = topFolder(factory);
        const ownedByOtherEntries = resolvedEntries
            .filter((other) => other.entryFile !== entryFile && other.factory !== undefined)
            .map((other) => isFactoryOrAccessorOf(other.factory));
        const isOwnCode = (path) =>
            path === entryPath ||
            topFolder(path) === KERNEL_FOLDER ||
            (topFolder(path) === ownFolder && !ownedByOtherEntries.some((owned) => owned(path)));
        return reachableChunks(chunksByFile, entryFile, { lazy: true }).flatMap((chunk) =>
            chunk.moduleIds
                .map((id) => packagePathOf(id, sourceDir))
                .filter((path) => path !== undefined && !isOwnCode(path))
                .map((path) => `${entryFile} → src/${path} (in ${chunk.fileName})`),
        );
    });
}

export function featureReachCheck() {
    return chunkCheck(
        "feature-reach",
        "a feature entry reaches package code outside kernel/ and its own folder, or another entry's factory or accessor",
        featureReachViolations,
    );
}

// What an entry reaches in the lib build, for the checks that run inside it. They read each chunk's
// imports and module ids: Rolldown moves, indents or drops the `// src/…` comments in emitted code.
import { readFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const NODE_MODULES = "/node_modules/";

export const SOURCE_DIR = resolve(PACKAGE_DIR, "src");

const posix = (path) => path.split(sep).join("/");
const pathOf = (moduleId) => posix(moduleId).split("?")[0];

const INLINED_LIBRARIES = JSON.parse(
    readFileSync(resolve(PACKAGE_DIR, "inlined-libraries.json"), "utf8"),
).map(({ name, sourceRoot }) => ({ name, prefix: `${posix(resolve(PACKAGE_DIR, sourceRoot))}/` }));

export function packagePathOf(moduleId, sourceDir = SOURCE_DIR) {
    const prefix = `${posix(sourceDir)}/`;
    const id = pathOf(moduleId);
    return id.startsWith(prefix) ? id.slice(prefix.length) : undefined;
}

/** `bpmnlint/lib/linter.js` for a bundled npm module, `<name>/<path>` for one of an inlined library. */
function bundledSpecifierOf(moduleId) {
    const id = pathOf(moduleId);
    // The editor sheet styles the injected features too, so a stylesheet says nothing about code.
    if (id.endsWith(".css")) return undefined;
    const start = id.lastIndexOf(NODE_MODULES);
    if (start !== -1) return id.slice(start + NODE_MODULES.length);
    const library = INLINED_LIBRARIES.find(({ prefix }) => id.startsWith(prefix));
    return library && `${library.name}/${id.slice(library.prefix.length)}`;
}

/** Whether a specifier names one of the packages or a path in it. */
export const namesPackage = (packages) => (specifier) =>
    packages.some((name) => specifier === name || specifier.startsWith(`${name}/`));

export function missingEntry(entryFile) {
    return `${entryFile} is not an entry chunk of the build; update this check's signal`;
}

/** The chunks an entry loads: statically, or with `lazy` through dynamic imports too. */
export function reachableChunks(chunksByFile, entryFile, { lazy }) {
    const reached = new Set();
    const pending = [entryFile];
    for (let file = pending.pop(); file !== undefined; file = pending.pop()) {
        const chunk = chunksByFile.get(file);
        if (chunk === undefined || reached.has(chunk)) continue;
        reached.add(chunk);
        pending.push(...chunk.imports, ...(lazy ? chunk.dynamicImports : []));
    }
    return [...reached];
}

/** The forbidden packages an entry imports or bundles on its static path; dynamic imports are allowed. */
export function forbiddenPackageViolations(chunks, entryFile, isForbidden) {
    const chunksByFile = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
    if (!chunksByFile.has(entryFile)) return [missingEntry(entryFile)];
    return reachableChunks(chunksByFile, entryFile, { lazy: false }).flatMap((chunk) => {
        const imported = chunk.imports.filter((file) => !chunksByFile.has(file));
        const bundled = chunk.moduleIds.map(bundledSpecifierOf).filter(Boolean);
        return [...new Set([...imported, ...bundled])]
            .filter(isForbidden)
            .map((specifier) => `${chunk.fileName} → ${specifier}`);
    });
}

/** A build plugin that fails the lib build with `message` and the violations. */
export function chunkCheck(name, message, violationsOf) {
    return {
        name,
        apply: "build",
        generateBundle(_options, bundle) {
            const chunks = Object.values(bundle).filter((output) => output.type === "chunk");
            const importsOf = (id) => {
                const info = this.getModuleInfo(id);
                return [...(info?.importedIds ?? []), ...(info?.dynamicallyImportedIds ?? [])];
            };
            const violations = violationsOf(chunks, { importsOf });
            if (violations.length > 0) {
                this.error(`${message}:\n  ${violations.join("\n  ")}`);
            }
        },
    };
}

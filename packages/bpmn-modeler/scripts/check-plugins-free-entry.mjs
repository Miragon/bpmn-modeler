// Plugin code runs with the page's full authority, so only a consumer that imports
// `/plugins` may ship the loader; no other entry may reach it, not even lazily.
import { chunkCheck, missingEntry, packagePathOf, reachableChunks } from "./chunkReach.mjs";
import { distName, PUBLISHED_ENTRIES } from "./publishedEntries.mjs";

const PLUGINS_SUBPATH = "./plugins";
const PLUGINS_ENTRY = `${distName(PLUGINS_SUBPATH)}.js`;
const PLUGINS_FOLDER = "plugins/";

export const PLUGIN_FREE_ENTRY_FILES = PUBLISHED_ENTRIES.filter(
    (subpath) => subpath !== PLUGINS_SUBPATH,
).map((subpath) => `${distName(subpath)}.js`);

const holdsPluginCode = (chunk) =>
    chunk.moduleIds.some((id) => packagePathOf(id)?.startsWith(PLUGINS_FOLDER));

export function pluginsFreeViolations(chunks) {
    const chunksByFile = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
    const missing = [...PLUGIN_FREE_ENTRY_FILES, PLUGINS_ENTRY].filter(
        (file) => !chunksByFile.has(file),
    );
    if (missing.length > 0) return missing.map(missingEntry);

    const reached = (entryFile) => reachableChunks(chunksByFile, entryFile, { lazy: true });
    if (!reached(PLUGINS_ENTRY).some(holdsPluginCode)) {
        return [
            `${PLUGINS_ENTRY} reaches no src/${PLUGINS_FOLDER} module; update this check's signal`,
        ];
    }
    return PLUGIN_FREE_ENTRY_FILES.flatMap((entryFile) =>
        reached(entryFile)
            .filter((chunk) => chunk.fileName === PLUGINS_ENTRY || holdsPluginCode(chunk))
            .map((chunk) => `${entryFile} → ${chunk.fileName}`),
    );
}

export function pluginsFreeCheck() {
    return chunkCheck(
        "plugins-free-entry",
        "an entry reaches the plugin loader, which must stay behind the /plugins subpath",
        pluginsFreeViolations,
    );
}

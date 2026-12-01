// Keep injected surface dependencies out of the mode entry, including its emitted chunks.
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve, relative } from "node:path";
import { withoutOwnSourcePaths } from "./ownSourcePaths.mjs";

const DIST_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../dist");
const MODE_ENTRY = "mode.js";

function isForbidden(spec) {
    return (
        spec === "bpmn-js" ||
        spec.startsWith("bpmn-js/") ||
        spec.startsWith("bpmn-js-") ||
        spec === "diagram-js" ||
        spec.startsWith("diagram-js/") ||
        spec.startsWith("diagram-js-") ||
        spec.startsWith("camunda") ||
        spec.startsWith("zeebe-") ||
        spec === "bpmnlint" ||
        spec.startsWith("bpmnlint/") ||
        spec.startsWith("@bpmn-io/") ||
        spec === "@miragon/bpmn-modeler-properties-panel" ||
        spec.startsWith("@miragon/bpmn-modeler-properties-panel/")
    );
}

// Catch lint code that was inlined instead of left as an external import.
const FORBIDDEN_CONTENT = /bpmnlint/;

// This scan covers static imports and re-exports only; dynamic imports are excluded.
const STATIC_SPECIFIER_PATTERNS = [
    /\bimport\s+[^;'"]*?\bfrom\s*["']([^"']+)["']/g,
    /\bexport\s+[^;'"]*?\bfrom\s*["']([^"']+)["']/g,
    /\bimport\s*["']([^"']+)["']/g,
];

function staticSpecifiers(code) {
    return STATIC_SPECIFIER_PATTERNS.flatMap((pattern) =>
        [...code.matchAll(pattern)].map((match) => match[1]),
    );
}

export function checkModePureEntry({ distDir = DIST_DIR } = {}) {
    const rootEntry = resolve(distDir, MODE_ENTRY);
    if (!existsSync(rootEntry)) {
        throw new Error(`${rootEntry} not found — run the lib build first.`);
    }

    const visited = new Set();
    const offenders = [];
    const queue = [rootEntry];

    while (queue.length > 0) {
        const file = queue.pop();
        if (visited.has(file)) continue;
        visited.add(file);

        const code = readFileSync(file, "utf8");
        if (FORBIDDEN_CONTENT.test(withoutOwnSourcePaths(code))) {
            offenders.push(`${relative(distDir, file)} → inlined lint stack`);
        }

        for (const spec of staticSpecifiers(code)) {
            if (spec.startsWith(".")) {
                const resolved = resolve(dirname(file), spec);
                if (existsSync(resolved)) queue.push(resolved);
                continue;
            }
            if (isForbidden(spec)) {
                offenders.push(`${relative(distDir, file)} → ${spec}`);
            }
        }
    }

    if (offenders.length > 0) {
        throw new Error(
            `the mode entry statically reaches the bpmn-js / Camunda / lint stack — the ` +
                `/mode subpath must inject its surfaces, never import them:\n  ${[...new Set(offenders)].join("\n  ")}`,
        );
    }

    return { staticChunkCount: visited.size - 1 };
}

function isMain() {
    return process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
}

if (isMain()) {
    try {
        const { staticChunkCount } = checkModePureEntry();
        console.log(
            `check-mode-pure-entry: dist/mode.js and its ${staticChunkCount} static chunks are surface-free.`,
        );
    } catch (error) {
        console.error(`check-mode-pure-entry: ${error.message}`);
        process.exitCode = 1;
    }
}

// Keep injected surface dependencies out of the mode entry, including its emitted chunks.
import { LINT_PACKAGES } from "./check-lint-free-entry.mjs";
import { chunkCheck, forbiddenPackageViolations, namesPackage } from "./chunkReach.mjs";

const FORBIDDEN_PREFIXES = ["bpmn-js-", "diagram-js-", "camunda", "zeebe-", "@bpmn-io/"];
const isForbiddenPackage = namesPackage([
    "bpmn-js",
    "diagram-js",
    "@miragon/bpmn-modeler-properties-panel",
    ...LINT_PACKAGES,
]);

const isForbidden = (specifier) =>
    isForbiddenPackage(specifier) ||
    FORBIDDEN_PREFIXES.some((prefix) => specifier.startsWith(prefix));

export function modePureViolations(chunks) {
    return forbiddenPackageViolations(chunks, "mode.js", isForbidden);
}

export function modePureCheck() {
    return chunkCheck(
        "mode-pure-entry",
        "the mode entry statically reaches the bpmn-js, Camunda or lint stack; the /mode subpath must inject its surfaces, never import them",
        modePureViolations,
    );
}

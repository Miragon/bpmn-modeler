// Single-file bundlers include reachable imports, so the design graph must exclude engine and lint stacks.
import { LINT_PACKAGES } from "./check-lint-free-entry.mjs";
import { chunkCheck, forbiddenPackageViolations, namesPackage } from "./chunkReach.mjs";

const isForbidden = namesPackage([
    "camunda-bpmn-moddle",
    "zeebe-bpmn-moddle",
    "camunda-bpmn-js-behaviors",
    "camunda-transaction-boundaries",
    "bpmn-js-element-templates",
    "@miragon/create-append-c7",
    "minisearch",
    ...LINT_PACKAGES,
]);

export function designPureViolations(chunks) {
    return forbiddenPackageViolations(chunks, "design.js", isForbidden);
}

export function designPureCheck() {
    return chunkCheck(
        "design-pure-entry",
        "the design entry statically reaches the Camunda or lint stack; the /design subpath must stay engine-neutral",
        designPureViolations,
    );
}

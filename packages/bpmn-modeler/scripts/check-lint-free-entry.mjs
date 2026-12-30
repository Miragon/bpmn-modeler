// Linting is injected by consumers; the root entry must not statically pull in its stack.
import { chunkCheck, forbiddenPackageViolations, namesPackage } from "./chunkReach.mjs";

export const LINT_PACKAGES = ["bpmnlint", "bpmn-js-bpmnlint", "@miragon/bpmnlint-plugin-rules"];

export function lintFreeViolations(chunks) {
    return forbiddenPackageViolations(chunks, "index.js", namesPackage(LINT_PACKAGES));
}

export function lintFreeCheck() {
    return chunkCheck(
        "lint-free-entry",
        "the root entry statically reaches the lint stack, which must stay behind the injectable /lint subpath",
        lintFreeViolations,
    );
}

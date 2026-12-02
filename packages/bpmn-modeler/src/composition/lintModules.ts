import type { ElementIdConvention, LintingOptions } from "../bpmnlint/port/lintOptions";

/**
 * The lint rule's convention for IDs generated from names, with its Miragon
 * defaults, so a surface built with the lint module never names an ID the rule
 * would flag; a host that reads a `.bpmnlintrc` hands in its options instead.
 */
export function lintElementIdConvention(
    linting: LintingOptions | undefined,
): ElementIdConvention | undefined {
    return linting ? linting.module.createElementIdConvention?.() : undefined;
}

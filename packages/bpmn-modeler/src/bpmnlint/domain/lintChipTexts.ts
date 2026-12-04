export const LINT_CHIP_TEXTS = {
    switchLabel: "Lint",
    switchTooltip: "Lint while editing",
    off: "Lint off",
} as const;

/** The chip's own keys; the counts reuse bpmn-js-bpmnlint's, which the shared library translates. */
export const LINT_CHIP_KEYS: readonly string[] = Object.values(LINT_CHIP_TEXTS);

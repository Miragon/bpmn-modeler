/** The canvas chip that shows linting's state and lets the user switch it, registered as `LINT_CHIP`. */
export interface LintChip {
    /** Linting runs: the switch is on and the counts show. */
    showOn(): void;
    /** Linting is switched off: the switch is off and the counts give way to a note. */
    showOff(): void;
    /** No lint config applies: the chip is not shown. */
    hide(): void;
    onSwitch(listener: (enabled: boolean) => void): void;
}

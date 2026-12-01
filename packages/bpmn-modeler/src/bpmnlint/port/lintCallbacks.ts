import type { LintRunEvent } from "@miragon/bpmn-modeler-types";

/**
 * The facade callbacks, registered as the `lintCallbacks` DI value.
 * `onLintResults` fires after every *in-page* run (never for an external push,
 * so a host feeding results does not echo them); `onLintingToggled` fires when
 * the user flips the in-canvas chrome, in every active tier.
 */
export interface LintCallbacks {
    onLintResults?: (event: LintRunEvent) => void;
    onLintingToggled?: (enabled: boolean) => void;
}

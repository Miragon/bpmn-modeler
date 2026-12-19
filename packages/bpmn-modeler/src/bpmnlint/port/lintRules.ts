import type { BpmnlintConfig, LintRunEvent } from "@miragon/bpmn-modeler-types";

import type { DefaultLintConfig } from "../domain/lintTierMachine";

export interface Linter {
    run(definitions: unknown): Promise<LintRunEvent>;
}

/** The rules and the linter the lint module brings. */
export interface LintRules {
    defaultConfig: DefaultLintConfig;
    linterFor(config: BpmnlintConfig): Linter;
}

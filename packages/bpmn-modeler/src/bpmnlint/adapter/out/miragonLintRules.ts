import { getDefaultLintConfig } from "@miragon/bpmnlint-plugin-rules";

import type { LintRules } from "../../port/lintRules";
import { BrowserLinter } from "./browserLinter";

/** Miragon's modeling layer on top of the structural rules, with the engine layer when asked. */
export const miragonLintRules: LintRules = {
    defaultConfig: (scope) => getDefaultLintConfig({ ...scope, preset: "modeling" }),
    linterFor: (config) => new BrowserLinter(config),
};

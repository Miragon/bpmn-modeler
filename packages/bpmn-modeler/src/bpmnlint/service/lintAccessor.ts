import type { BpmnlintConfig, LintResults } from "@miragon/bpmn-modeler-types";

import type { EditingSurface } from "../../kernel/port/bpmnSurface";
import { LINT_SERVICE } from "../domain/lintNames";

/**
 * @experimental What a host calls on a surface's lint module. A config-less
 * `startInPageLinting()` resets a handed-back host config to the resolved
 * default or mode rules.
 */
export interface LintAccessor {
    applyLintResults(results: LintResults | null): void;
    applyLintingDisabled(): void;
    startInPageLinting(config?: BpmnlintConfig, configToken?: string): void;
}

interface OptionalInjector {
    get<T>(name: string, strict: false): T | null;
}

/** @experimental `undefined` on a surface built without the lint module. */
export function lintOf(surface: Pick<EditingSurface, "getService">): LintAccessor | undefined {
    const service = surface
        .getService<OptionalInjector>("injector")
        .get<LintAccessor>(LINT_SERVICE, false);
    if (!service) {
        return undefined;
    }
    return {
        applyLintResults: (results) => {
            service.applyLintResults(results);
        },
        applyLintingDisabled: () => {
            service.applyLintingDisabled();
        },
        startInPageLinting: (config, configToken) => {
            service.startInPageLinting(config, configToken);
        },
    };
}

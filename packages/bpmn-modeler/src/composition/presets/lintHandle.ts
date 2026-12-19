import { type LintAccessor, lintOf } from "../../bpmnlint/service/lintAccessor";
import type { EditingSurface } from "../../kernel/port/bpmnSurface";
import type { SurfaceReporter } from "../../kernel/service/reporting";

/**
 * The presets' lint methods over `surface`. Lint is opt-in, so on a surface
 * built without the lint module every method warns and does nothing: an
 * unconditional host push must not depend on how the surface was built. A
 * destroyed surface is not that case; its `NoModelerError` goes through.
 */
export function lintHandleOf(
    surface: Pick<EditingSurface, "getService">,
    reporter: Pick<SurfaceReporter, "warn">,
): LintAccessor {
    return createLintHandleMethods(
        () => lintOf(surface),
        (message) => reporter.warn(message),
    );
}

export function createLintHandleMethods(
    resolveService: () => LintAccessor | undefined,
    warn: (message: string) => void,
): LintAccessor {
    const ignore = (action: string): void =>
        warn(`${action} ignored: this surface was created without a lint module`);

    return {
        applyLintResults(results) {
            const service = resolveService();
            if (!service) {
                ignore("applyLintResults");
                return;
            }
            service.applyLintResults(results);
        },
        applyLintingDisabled() {
            const service = resolveService();
            if (!service) {
                ignore("applyLintingDisabled");
                return;
            }
            service.applyLintingDisabled();
        },
        startInPageLinting(config, configToken) {
            const service = resolveService();
            if (!service) {
                ignore("startInPageLinting");
                return;
            }
            service.startInPageLinting(config, configToken);
        },
    };
}

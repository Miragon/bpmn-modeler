import type { Engine } from "@miragon/bpmn-modeler-types";

import type { BpmnFeature } from "../../../kernel/domain/bpmnFeature";
import type { ModelerMode } from "../../../kernel/domain/surfaceMode";
import type { LintTierInit } from "../../domain/lintTierMachine";
import type { LintCallbacks } from "../../port/lintCallbacks";
import type { LintingOptions } from "../../port/lintOptions";

/** @experimental */
export interface LintFeatureOptions extends LintCallbacks {
    /** The tier and the host-injected `/lint` module; omitted or `false` registers none. */
    readonly linting: LintingOptions | undefined;
    readonly engine?: Engine;
    readonly mode: ModelerMode;
    /**
     * Logs the one-time migration notice for an omitted `linting`, which once enabled
     * in-page linting. Off for a surface that never linted implicitly, such as Design.
     */
    readonly nudgeWhenOmitted?: boolean;
}

// Fires at most once per page: an omitted `linting` used to enable in-page
// linting, so a silent upgrade would strip a consumer's linter without a word.
let migrationNoticeShown = false;

/**
 * @experimental Linting for the chosen tier, from the host-injected `/lint` module,
 * so the lint stack never reaches a client that leaves the module out. In-page
 * linting carries the mode, the engine and the optional per-mode config the tier
 * machine resolves against; the external tier paints host-pushed results.
 */
export function lint(options: LintFeatureOptions): BpmnFeature {
    return { id: "lint", modules: lintModules(options) };
}

function lintModules({
    linting,
    engine,
    mode,
    onLintResults,
    onLintingToggled,
    nudgeWhenOmitted = true,
}: LintFeatureOptions): unknown[] {
    if (linting === undefined) {
        if (nudgeWhenOmitted && !migrationNoticeShown) {
            migrationNoticeShown = true;
            console.info(
                "@miragon/bpmn-modeler: linting is off because no lint module was supplied. " +
                    'Pass `linting: { module: await import("@miragon/bpmn-modeler/lint") }` to ' +
                    "enable in-page linting, or `linting: false` to silence this notice.",
            );
        }
        return [];
    }
    if (linting === false) {
        return [];
    }
    // Only `{ results: "external" }` opts out of in-page; narrowing on `results`
    // keeps `config` off the external variant.
    const tier: LintTierInit =
        linting.results === "external"
            ? { tier: "external", engine, mode, config: undefined }
            : { tier: "in-page", engine, mode, config: linting.config };
    return [linting.module.createLintModule(tier, { onLintResults, onLintingToggled })];
}

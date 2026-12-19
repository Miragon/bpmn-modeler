import type { ElementIdConventionOptions } from "@miragon/bpmn-modeler-types";

import type { LintConfigOption } from "../domain/lintConfigResolution";
import type { LintTierInit } from "../domain/lintTierMachine";
import type { LintCallbacks } from "./lintCallbacks";

/**
 * [B] The convention IDs generated from names follow, in the shape of the
 * bpmnlint rule `@miragon/rules/element-id-naming`'s `ElementIdConvention`.
 * `createElementIdConvention` from `@miragon/bpmn-modeler/lint` builds it, with
 * the rule's options from a `.bpmnlintrc` or its Miragon defaults. Until one is
 * handed in, a surface built with `linting.module` follows the rule's Miragon
 * defaults; one without lint module starts an ID with the element's type in
 * camelCase, then a camelCase name.
 */
export interface ElementIdConvention {
    /** Every prefix an ID of this business object may start with, the one to write first. */
    prefixesFor(element: object): string[];
    /** The case of the name after the prefix. */
    readonly case: { readonly label: string; readonly pattern: RegExp };
}

// A structural interface avoids API Extractor rollup failures on relative import() types.
/**
 * [B] The namespace of `@miragon/bpmn-modeler/lint`, imported and handed in by
 * the host. The lint stack (`bpmn-js-bpmnlint`, `bpmnlint`, the rule plugin, and
 * its CSS) lives behind this subpath so a `linting: false` consumer never pulls
 * it into the module graph — even under single-file bundlers, where a reachable
 * internal dynamic import can no longer be tree-shaken.
 *
 * ```ts
 * linting: { module: await import("@miragon/bpmn-modeler/lint") }
 * ```
 */
export interface LintModule {
    createLintModule(tier: LintTierInit, callbacks: LintCallbacks): unknown;
    /**
     * The convention of the rule `@miragon/rules/element-id-naming`. A surface
     * built with this module names generated IDs after it until
     * {@link ElementIdOptions.convention} hands in another.
     */
    createElementIdConvention?(options?: ElementIdConventionOptions): ElementIdConvention;
}

/**
 * [B] Linting configuration tiers. Injection-only: the lint stack is never
 * bundled by the package, so every on-tier requires a `module` the host imports
 * from `@miragon/bpmn-modeler/lint`.
 *
 * - *(omitted)* — linting off, with a one-time `console.info` migration nudge.
 * - `false` — linting off entirely (no chip, no overlay), silent and explicit.
 * - `{ module, config? }` — in-page linting with the injected {@link LintModule}.
 *   `config` is either the per-mode zero-config default (omitted), a single
 *   {@link BpmnlintConfig} applied verbatim in both modes, or a
 *   {@link LintConfigByMode} map to lint Design and Implement differently on one
 *   instance (re-resolved on {@link BpmnModelerHandle.setMode}). The mode default
 *   drops the Camunda engine layer in Design and keeps it in Implement. Rules the
 *   bundled resolver cannot resolve degrade gracefully and are reported via
 *   {@link LintRunEvent.unresolved} rather than failing the pass.
 * - `{ module, results: "external" }` — the modeler renders results the host
 *   computes and pushes through {@link BpmnModelerHandle.applyLintResults}; no
 *   in-webview linter runs. `module` is still required — the external tier needs
 *   {@link LintModule} to paint and to service a `startInPageLinting` handback.
 */
export type LintingOptions =
    | false
    | { module: LintModule; config?: LintConfigOption; results?: never }
    | { module: LintModule; results: "external" };

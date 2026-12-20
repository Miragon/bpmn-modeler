// @vitest-environment node
import type { BpmnlintConfig, LintResults } from "@miragon/bpmn-modeler-types";
import { getDefaultLintConfig } from "@miragon/bpmnlint-plugin-rules";
import { describe, expect, it } from "vitest";

import {
    type DefaultLintConfig,
    type LintTierEffect,
    type LintTierEvent,
    type LintTierInit,
    LintTierMachine,
    type LintTierState,
} from "./lintTierMachine";

const DESIGN_RULES: BpmnlintConfig = { rules: { "label-required": "warn" } };
const IMPLEMENT_RULES: BpmnlintConfig = { rules: { "label-required": "error" } };
const BY_MODE = { design: DESIGN_RULES, implement: IMPLEMENT_RULES };
const WORKSPACE_V1: BpmnlintConfig = { extends: "bpmnlint:recommended" };
const WORKSPACE_V2: BpmnlintConfig = { extends: "bpmnlint:all" };
const PUSHED: LintResults = { "rule-y": [{ id: "B", message: "y", category: "error" }] };

const IN_PAGE: LintTierState = {
    tier: "in-page",
    mode: "implement",
    engine: "c7",
    explicitConfig: BY_MODE,
};
const EXTERNAL: LintTierState = { ...IN_PAGE, tier: "external" };
const DISABLED: LintTierState = { ...IN_PAGE, tier: "in-page-disabled" };
const COVERED_V1 = { hostConfig: WORKSPACE_V1, configToken: "cfg-v1" } as const;
const C8_DEFAULT: LintTierState = { tier: "in-page", mode: "implement", engine: "c8" };
const C8_87_DEFAULT: LintTierState = { ...C8_DEFAULT, engineVersion: "8.7.0" };
const C8_87_RULES = getDefaultLintConfig({
    engine: "c8",
    engineVersion: "8.7.0",
    preset: "modeling",
});

// The rule plugin's defaults, as the lint module hands them in.
const MIRAGON_DEFAULTS: DefaultLintConfig = (scope) =>
    getDefaultLintConfig({ ...scope, preset: "modeling" });

const ACTIVATE: LintTierEffect = { kind: "activateInPage" };
const RENDER_DISABLED: LintTierEffect = { kind: "renderDisabled" };
const build = (config: BpmnlintConfig): LintTierEffect => ({ kind: "buildLinter", config });

interface StartRow {
    readonly behaviour: string;
    readonly init: LintTierInit;
    readonly diagramLoaded: boolean;
    readonly state: LintTierState;
    readonly effects: readonly LintTierEffect[];
}

interface TransitionRow {
    readonly behaviour: string;
    readonly from: LintTierState;
    readonly event: LintTierEvent;
    readonly diagramLoaded?: boolean;
    readonly to: LintTierState;
    readonly effects: readonly LintTierEffect[];
}

const STARTS: StartRow[] = [
    {
        behaviour: "lints a diagram that is already loaded at once",
        init: { tier: "in-page", engine: "c7", mode: "implement", config: BY_MODE },
        diagramLoaded: true,
        state: IN_PAGE,
        effects: [build(IMPLEMENT_RULES), ACTIVATE],
    },
    {
        behaviour: "builds the in-page linter before the first import but waits to activate",
        init: { tier: "in-page", engine: "c7", mode: "implement", config: BY_MODE },
        diagramLoaded: false,
        state: IN_PAGE,
        effects: [build(IMPLEMENT_RULES)],
    },
    {
        behaviour: "starts an external instance idle until the host pushes",
        init: { tier: "external", engine: "c7", mode: "implement" },
        diagramLoaded: true,
        state: { tier: "external", engine: "c7", mode: "implement" },
        effects: [],
    },
    {
        behaviour: "starts an unknown tier from an untyped consumer as external",
        init: { tier: "results" as LintTierInit["tier"], engine: "c7", mode: "implement" },
        diagramLoaded: true,
        state: { tier: "external", engine: "c7", mode: "implement" },
        effects: [],
    },
    {
        behaviour: "lints Implement with the engine-aware default when no config is given",
        init: { tier: "in-page", engine: "c7", mode: "implement" },
        diagramLoaded: false,
        state: { tier: "in-page", engine: "c7", mode: "implement" },
        effects: [build(getDefaultLintConfig({ engine: "c7", preset: "modeling" }))],
    },
    {
        behaviour: "lints Design with the engine-neutral default",
        init: { tier: "in-page", engine: "c7", mode: "design" },
        diagramLoaded: false,
        state: { tier: "in-page", engine: "c7", mode: "design" },
        effects: [build(getDefaultLintConfig({ preset: "modeling" }))],
    },
];

const DIAGRAM_IMPORTS: TransitionRow[] = [
    {
        behaviour: "activates the in-page linter on import",
        from: IN_PAGE,
        event: { type: "diagramImported" },
        to: IN_PAGE,
        effects: [ACTIVATE],
    },
    {
        behaviour: "leaves an external instance to the host's pushes on import",
        from: EXTERNAL,
        event: { type: "diagramImported" },
        to: EXTERNAL,
        effects: [],
    },
    {
        behaviour: "keeps a user-disabled linter off across a re-import",
        from: DISABLED,
        event: { type: "diagramImported" },
        to: DISABLED,
        effects: [],
    },
    {
        behaviour: "lints an imported diagram against the engine version it targets",
        from: C8_DEFAULT,
        event: { type: "diagramImported", engineVersion: "8.7.0" },
        to: C8_87_DEFAULT,
        effects: [build(C8_87_RULES), ACTIVATE],
    },
    {
        behaviour: "keeps the linter when a re-import targets the same engine version",
        from: C8_87_DEFAULT,
        event: { type: "diagramImported", engineVersion: "8.7.0" },
        to: C8_87_DEFAULT,
        effects: [ACTIVATE],
    },
    {
        behaviour: "keeps a workspace config when the engine version changes",
        from: { ...C8_DEFAULT, ...COVERED_V1 },
        event: { type: "diagramImported", engineVersion: "8.7.0" },
        to: { ...C8_87_DEFAULT, ...COVERED_V1 },
        effects: [ACTIVATE],
    },
    {
        behaviour: "remembers the engine version of a diagram imported while off",
        from: { ...C8_DEFAULT, tier: "in-page-disabled" },
        event: { type: "diagramImported", engineVersion: "8.7.0" },
        to: { ...C8_87_DEFAULT, tier: "in-page-disabled" },
        effects: [],
    },
];

const DIAGRAM_PATCHES: TransitionRow[] = [
    {
        behaviour: "keeps the linter and its run when a patch declares the same engine version",
        from: C8_87_DEFAULT,
        event: { type: "diagramPatched", engineVersion: "8.7.0" },
        to: C8_87_DEFAULT,
        effects: [],
    },
    {
        behaviour: "lints against the engine version a patch declares",
        from: C8_DEFAULT,
        event: { type: "diagramPatched", engineVersion: "8.7.0" },
        to: C8_87_DEFAULT,
        effects: [build(C8_87_RULES), ACTIVATE],
    },
    {
        behaviour: "remembers the engine version a patch declares while off",
        from: { ...C8_DEFAULT, tier: "in-page-disabled" },
        event: { type: "diagramPatched", engineVersion: "8.7.0" },
        to: { ...C8_87_DEFAULT, tier: "in-page-disabled" },
        effects: [],
    },
];

const IN_PAGE_REQUESTS: TransitionRow[] = [
    {
        behaviour: "hands an external instance over to in-page linting with the mode default",
        from: EXTERNAL,
        event: { type: "inPageLintingRequested" },
        to: IN_PAGE,
        effects: [build(IMPLEMENT_RULES), ACTIVATE],
    },
    {
        behaviour: "defers the handback's activation until a diagram is imported",
        from: EXTERNAL,
        event: { type: "inPageLintingRequested" },
        diagramLoaded: false,
        to: IN_PAGE,
        effects: [build(IMPLEMENT_RULES)],
    },
    {
        behaviour: "resolves the handback against a mode stored while external",
        from: { ...EXTERNAL, mode: "design" },
        event: { type: "inPageLintingRequested" },
        to: { ...IN_PAGE, mode: "design" },
        effects: [build(DESIGN_RULES), ACTIVATE],
    },
    {
        behaviour: "lints the workspace config the host hands back",
        from: EXTERNAL,
        event: { type: "inPageLintingRequested", config: WORKSPACE_V1, configToken: "cfg-v1" },
        to: { ...IN_PAGE, ...COVERED_V1 },
        effects: [build(WORKSPACE_V1), ACTIVATE],
    },
    {
        behaviour: "lints a token-less workspace config",
        from: IN_PAGE,
        event: { type: "inPageLintingRequested", config: WORKSPACE_V1 },
        to: { ...IN_PAGE, hostConfig: WORKSPACE_V1 },
        effects: [build(WORKSPACE_V1), ACTIVATE],
    },
    {
        behaviour: "ignores a repeat of the live config version",
        from: { ...IN_PAGE, ...COVERED_V1 },
        event: { type: "inPageLintingRequested", config: WORKSPACE_V1, configToken: "cfg-v1" },
        to: { ...IN_PAGE, ...COVERED_V1 },
        effects: [],
    },
    {
        behaviour: "trusts the token over the payload for the live config version",
        from: { ...IN_PAGE, ...COVERED_V1 },
        event: { type: "inPageLintingRequested", config: WORKSPACE_V2, configToken: "cfg-v1" },
        to: { ...IN_PAGE, ...COVERED_V1 },
        effects: [],
    },
    {
        behaviour: "rebuilds for a new config version",
        from: { ...IN_PAGE, ...COVERED_V1 },
        event: { type: "inPageLintingRequested", config: WORKSPACE_V2, configToken: "cfg-v2" },
        to: { ...IN_PAGE, hostConfig: WORKSPACE_V2, configToken: "cfg-v2" },
        effects: [build(WORKSPACE_V2), ACTIVATE],
    },
    {
        behaviour: "resets a live workspace config to the mode default when the host sends none",
        from: { ...IN_PAGE, ...COVERED_V1 },
        event: { type: "inPageLintingRequested" },
        to: IN_PAGE,
        effects: [build(IMPLEMENT_RULES), ACTIVATE],
    },
    {
        behaviour: "ignores a repeat payload-free handback while the mode default is live",
        from: IN_PAGE,
        event: { type: "inPageLintingRequested" },
        to: IN_PAGE,
        effects: [],
    },
    {
        behaviour: "re-activates the same config version after a host disabled push",
        from: { ...EXTERNAL, ...COVERED_V1 },
        event: { type: "inPageLintingRequested", config: WORKSPACE_V1, configToken: "cfg-v1" },
        to: { ...IN_PAGE, ...COVERED_V1 },
        effects: [build(WORKSPACE_V1), ACTIVATE],
    },
    {
        behaviour: "drops a workspace config kept through a host push when the host sends none",
        from: { ...EXTERNAL, ...COVERED_V1 },
        event: { type: "inPageLintingRequested" },
        to: IN_PAGE,
        effects: [build(IMPLEMENT_RULES), ACTIVATE],
    },
    {
        behaviour: "records the host's config but keeps a user-disabled linter off",
        from: DISABLED,
        event: { type: "inPageLintingRequested", config: WORKSPACE_V1, configToken: "cfg-v1" },
        to: { ...DISABLED, ...COVERED_V1 },
        effects: [],
    },
    {
        behaviour: "records a payload-free reset but keeps a user-disabled linter off",
        from: { ...DISABLED, ...COVERED_V1 },
        event: { type: "inPageLintingRequested" },
        to: DISABLED,
        effects: [],
    },
];

const MODE_CHANGES: TransitionRow[] = [
    {
        behaviour: "ignores a switch to the current mode",
        from: IN_PAGE,
        event: { type: "modeChanged", mode: "implement" },
        to: IN_PAGE,
        effects: [],
    },
    {
        behaviour: "re-resolves the in-page linter for the new mode",
        from: IN_PAGE,
        event: { type: "modeChanged", mode: "design" },
        to: { ...IN_PAGE, mode: "design" },
        effects: [build(DESIGN_RULES), ACTIVATE],
    },
    {
        behaviour: "re-resolves without activating while no diagram is loaded",
        from: IN_PAGE,
        event: { type: "modeChanged", mode: "design" },
        diagramLoaded: false,
        to: { ...IN_PAGE, mode: "design" },
        effects: [build(DESIGN_RULES)],
    },
    {
        behaviour: "keeps a mode-invariant workspace config across a mode switch",
        from: { ...IN_PAGE, ...COVERED_V1 },
        event: { type: "modeChanged", mode: "design" },
        to: { ...IN_PAGE, ...COVERED_V1, mode: "design" },
        effects: [],
    },
    {
        behaviour: "stores the mode for a later handback while external",
        from: EXTERNAL,
        event: { type: "modeChanged", mode: "design" },
        to: { ...EXTERNAL, mode: "design" },
        effects: [],
    },
    {
        behaviour: "stores the mode for the re-enable while user-disabled",
        from: DISABLED,
        event: { type: "modeChanged", mode: "design" },
        to: { ...DISABLED, mode: "design" },
        effects: [],
    },
];

const HOST_PUSHES: TransitionRow[] = [
    {
        behaviour: "lets pushed results take an in-page instance over",
        from: IN_PAGE,
        event: { type: "hostResultsPushed", results: PUSHED },
        to: EXTERNAL,
        effects: [{ kind: "renderResults", results: PUSHED }],
    },
    {
        behaviour: "keeps the workspace config through pushed results",
        from: { ...IN_PAGE, ...COVERED_V1 },
        event: { type: "hostResultsPushed", results: PUSHED },
        to: { ...EXTERNAL, ...COVERED_V1 },
        effects: [{ kind: "renderResults", results: PUSHED }],
    },
    {
        behaviour: "renders pushed results over a user-disabled linter",
        from: DISABLED,
        event: { type: "hostResultsPushed", results: PUSHED },
        to: EXTERNAL,
        effects: [{ kind: "renderResults", results: PUSHED }],
    },
    {
        behaviour: "passes a null push on so the overlays clear",
        from: EXTERNAL,
        event: { type: "hostResultsPushed", results: null },
        to: EXTERNAL,
        effects: [{ kind: "renderResults", results: null }],
    },
    {
        behaviour: "shows the host's disabled state over an in-page instance",
        from: IN_PAGE,
        event: { type: "hostDisabledLinting" },
        to: EXTERNAL,
        effects: [RENDER_DISABLED],
    },
    {
        behaviour: "keeps the workspace config through a host disabled push",
        from: { ...IN_PAGE, ...COVERED_V1 },
        event: { type: "hostDisabledLinting" },
        to: { ...EXTERNAL, ...COVERED_V1 },
        effects: [RENDER_DISABLED],
    },
    {
        behaviour: "shows the host's disabled state over an external instance",
        from: EXTERNAL,
        event: { type: "hostDisabledLinting" },
        to: EXTERNAL,
        effects: [RENDER_DISABLED],
    },
];

const USER_TOGGLES: TransitionRow[] = [
    {
        behaviour: "turns an in-page linter off at once",
        from: IN_PAGE,
        event: { type: "userTurnedLintingOff" },
        to: DISABLED,
        effects: [RENDER_DISABLED],
    },
    {
        behaviour: "leaves an external instance's off switch to the host's answer",
        from: EXTERNAL,
        event: { type: "userTurnedLintingOff" },
        to: EXTERNAL,
        effects: [],
    },
    {
        behaviour: "ignores turning off a linter that is already off",
        from: DISABLED,
        event: { type: "userTurnedLintingOff" },
        to: DISABLED,
        effects: [],
    },
    {
        behaviour: "re-enables with a fresh linter for the mode default",
        from: DISABLED,
        event: { type: "userTurnedLintingOn" },
        to: IN_PAGE,
        effects: [build(IMPLEMENT_RULES), ACTIVATE],
    },
    {
        behaviour: "applies a mode switch made while off on re-enable",
        from: { ...DISABLED, mode: "design" },
        event: { type: "userTurnedLintingOn" },
        to: { ...IN_PAGE, mode: "design" },
        effects: [build(DESIGN_RULES), ACTIVATE],
    },
    {
        behaviour: "re-enables with the workspace config the host handed back while off",
        from: { ...DISABLED, ...COVERED_V1 },
        event: { type: "userTurnedLintingOn" },
        to: { ...IN_PAGE, ...COVERED_V1 },
        effects: [build(WORKSPACE_V1), ACTIVATE],
    },
    {
        behaviour: "activates on re-enable without waiting for an import",
        from: DISABLED,
        event: { type: "userTurnedLintingOn" },
        diagramLoaded: false,
        to: IN_PAGE,
        effects: [build(IMPLEMENT_RULES), ACTIVATE],
    },
    {
        behaviour: "leaves an external instance's on switch to the host",
        from: EXTERNAL,
        event: { type: "userTurnedLintingOn" },
        to: EXTERNAL,
        effects: [],
    },
    {
        behaviour: "turns back on against the engine version imported while off",
        from: { ...C8_87_DEFAULT, tier: "in-page-disabled" },
        event: { type: "userTurnedLintingOn" },
        to: C8_87_DEFAULT,
        effects: [build(C8_87_RULES), ACTIVATE],
    },
    {
        behaviour: "ignores turning on a linter that is already on",
        from: IN_PAGE,
        event: { type: "userTurnedLintingOn" },
        to: IN_PAGE,
        effects: [],
    },
];

describe("LintTierMachine.start", () => {
    it.each(STARTS)("$behaviour", ({ init, diagramLoaded, state, effects }) => {
        const start = LintTierMachine.start(init, diagramLoaded, MIRAGON_DEFAULTS);

        expect({ state: start.machine.state, effects: start.effects }).toEqual({ state, effects });
    });
});

describe.each([
    { trigger: "a diagram import", rows: DIAGRAM_IMPORTS },
    { trigger: "a patched peer change", rows: DIAGRAM_PATCHES },
    { trigger: "an in-page request from the host", rows: IN_PAGE_REQUESTS },
    { trigger: "a mode change", rows: MODE_CHANGES },
    { trigger: "a host push", rows: HOST_PUSHES },
    { trigger: "a user toggle", rows: USER_TOGGLES },
])("LintTierMachine.reduce on $trigger", ({ rows }) => {
    it.each(rows)("$behaviour", ({ from, event, diagramLoaded = true, to, effects }) => {
        const transition = new LintTierMachine(from, MIRAGON_DEFAULTS).reduce(event, diagramLoaded);

        expect({ state: transition.machine.state, effects: transition.effects }).toEqual({
            state: to,
            effects,
        });
    });
});

describe("LintTierMachine.lintsInPage", () => {
    it.each([
        { tier: "in-page", state: IN_PAGE, expected: true },
        { tier: "external", state: EXTERNAL, expected: false },
        { tier: "in-page-disabled", state: DISABLED, expected: false },
    ])("is $expected in the $tier tier", ({ state, expected }) => {
        expect(new LintTierMachine(state, MIRAGON_DEFAULTS).lintsInPage()).toBe(expected);
    });
});

/** Whether a config pulls in the Camunda engine (deployability) layer. */
function hasCamundaLayer(config: BpmnlintConfig): boolean {
    return JSON.stringify(config).includes("camunda-compat");
}

function builtConfig(effects: readonly LintTierEffect[]): BpmnlintConfig {
    const built = effects.find((effect) => effect.kind === "buildLinter");
    if (built?.kind !== "buildLinter") {
        throw new Error("no linter was built");
    }
    return built.config;
}

function configAtStart(init: Omit<LintTierInit, "tier">): BpmnlintConfig {
    return builtConfig(
        LintTierMachine.start({ ...init, tier: "in-page" }, false, MIRAGON_DEFAULTS).effects,
    );
}

function configAfterImport(
    init: Omit<LintTierInit, "tier">,
    engineVersion: string,
): BpmnlintConfig {
    const { machine } = LintTierMachine.start(
        { ...init, tier: "in-page" },
        false,
        MIRAGON_DEFAULTS,
    );
    return builtConfig(machine.reduce({ type: "diagramImported", engineVersion }, true).effects);
}

describe("LintTierMachine: the config it lints with", () => {
    it("applies a single config verbatim in both modes", () => {
        const config: BpmnlintConfig = { rules: { "label-required": "warn" } };
        expect(configAtStart({ mode: "design", engine: "c7", config })).toBe(config);
        expect(configAtStart({ mode: "implement", engine: "c7", config })).toBe(config);
    });

    it("applies an empty config verbatim instead of reading it as a by-mode map", () => {
        const empty: BpmnlintConfig = {};
        expect(configAtStart({ mode: "implement", engine: "c7", config: empty })).toBe(empty);
    });

    it("picks the by-mode entry for the active mode", () => {
        const design: BpmnlintConfig = { extends: "bpmnlint:recommended" };
        const implement: BpmnlintConfig = { extends: "bpmnlint:all" };
        const config = { design, implement };
        expect(configAtStart({ mode: "design", engine: "c7", config })).toBe(design);
        expect(configAtStart({ mode: "implement", engine: "c7", config })).toBe(implement);
    });

    it("falls back to the mode default for a missing by-mode entry", () => {
        const implement: BpmnlintConfig = { extends: "bpmnlint:all" };
        const resolved = configAtStart({ mode: "design", engine: "c7", config: { implement } });
        expect(resolved).not.toBe(implement);
        expect(hasCamundaLayer(resolved)).toBe(false);
    });

    it("adds the Camunda engine layer only for the implement default", () => {
        expect(hasCamundaLayer(configAtStart({ mode: "implement", engine: "c7" }))).toBe(true);
        expect(hasCamundaLayer(configAtStart({ mode: "design", engine: "c7" }))).toBe(false);
    });

    it("lints the implement default against the engine version the diagram targets", () => {
        expect(configAfterImport({ mode: "implement", engine: "c8" }, "8.7.0").extends).toContain(
            "plugin:camunda-compat/camunda-cloud-8-7",
        );
    });

    it("keeps the engine version out of the design default", () => {
        expect(hasCamundaLayer(configAfterImport({ mode: "design", engine: "c8" }, "8.7.0"))).toBe(
            false,
        );
    });

    it("never adds the engine layer when no engine is given", () => {
        expect(hasCamundaLayer(configAtStart({ mode: "implement" }))).toBe(false);
        expect(hasCamundaLayer(configAtStart({ mode: "design" }))).toBe(false);
    });
});

describe("LintTierMachine: the default it asks for", () => {
    // Echoes the scope, so each row shows what the machine asked the defaults for.
    const scopeOf: DefaultLintConfig = (scope) => ({ extends: JSON.stringify(scope) });

    it.each([
        { mode: "implement", engine: "c7", version: undefined, scope: '{"engine":"c7"}' },
        {
            mode: "implement",
            engine: "c8",
            version: "8.7.0",
            scope: '{"engine":"c8","engineVersion":"8.7.0"}',
        },
        { mode: "design", engine: "c8", version: "8.7.0", scope: "{}" },
        { mode: "implement", engine: undefined, version: undefined, scope: "{}" },
    ] as const)(
        "asks for $scope in $mode on $engine $version",
        ({ mode, engine, version, scope }) => {
            const start = LintTierMachine.start({ tier: "in-page", mode, engine }, false, scopeOf);
            const imported = start.machine.reduce(
                { type: "diagramImported", engineVersion: version },
                true,
            );
            // An import that leaves the version as it was builds no second linter.
            const effects = [...imported.effects, ...start.effects];

            expect(builtConfig(effects).extends).toBe(scope);
        },
    );
});

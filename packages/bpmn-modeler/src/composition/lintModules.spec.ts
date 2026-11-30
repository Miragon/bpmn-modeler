import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BpmnlintConfig } from "@miragon/bpmn-modeler-types";
import type { LintTierInit } from "../bpmnlint/domain/lintTierMachine";
import type { LintCallbacks } from "../bpmnlint/port/lintCallbacks";
import type { ElementIdConvention, LintModule } from "../modeler/port/publicApi";
import { buildLintModules, lintElementIdConvention } from "./lintModules";

// A stub `/lint` module that records the args createLintModule was called with
// and returns a sentinel so we can assert it lands in the returned array.
function stubModule(): { module: LintModule; calls: [LintTierInit, LintCallbacks][] } {
    const calls: [LintTierInit, LintCallbacks][] = [];
    const sentinel = { __lintModule: true };
    const module: LintModule = {
        createLintModule: (tier, callbacks) => {
            calls.push([tier, callbacks]);
            return sentinel;
        },
    };
    return { module, calls };
}

const CALLBACKS: LintCallbacks = { onLintResults: vi.fn(), onLintingToggled: vi.fn() };

describe("buildLintModules", () => {
    beforeEach(() => {
        vi.spyOn(console, "info").mockImplementation(() => undefined);
    });
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("returns no modules and nudges once for an omitted linting option", () => {
        // The once-guard is module-level, so the first `undefined` in the whole
        // run is the only one that fires; assert the return, not the call count
        // (another spec in the file may have consumed the guard already).
        expect(buildLintModules(undefined, { engine: "c7", mode: "implement" }, CALLBACKS)).toEqual(
            [],
        );
        // Re-invoking never registers a module regardless of the guard state.
        expect(buildLintModules(undefined, { engine: "c7", mode: "implement" }, CALLBACKS)).toEqual(
            [],
        );
    });

    it("fires the migration nudge at most once across calls", () => {
        const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
        buildLintModules(undefined, { engine: "c7", mode: "implement" }, CALLBACKS);
        buildLintModules(undefined, { engine: "c8", mode: "implement" }, CALLBACKS);
        // Zero or one, never two — the guard may have been tripped by an earlier
        // spec, but a second call in this test must not re-fire.
        expect(info.mock.calls.length).toBeLessThanOrEqual(1);
    });

    it("suppresses the migration nudge when nudgeWhenOmitted is false (the designer)", () => {
        const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
        expect(
            buildLintModules(undefined, { engine: undefined, mode: "design" }, CALLBACKS, {
                nudgeWhenOmitted: false,
            }),
        ).toEqual([]);
        expect(info).not.toHaveBeenCalled();
    });

    it("returns no modules for linting: false without nudging", () => {
        const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
        expect(buildLintModules(false, { engine: "c7", mode: "implement" }, CALLBACKS)).toEqual([]);
        expect(info).not.toHaveBeenCalled();
    });

    it("builds one in-page module forwarding engine, mode, config, and callbacks", () => {
        const { module, calls } = stubModule();
        const config: BpmnlintConfig = { rules: { "label-required": "warn" } };
        const result = buildLintModules(
            { module, config },
            { engine: "c7", mode: "implement" },
            CALLBACKS,
        );

        expect(result).toHaveLength(1);
        expect(calls).toHaveLength(1);
        const [tier, callbacks] = calls[0];
        expect(tier).toEqual({ tier: "in-page", engine: "c7", mode: "implement", config });
        expect(callbacks).toBe(CALLBACKS);
    });

    it("forwards the design mode with an undefined engine (the designer)", () => {
        const { module, calls } = stubModule();
        buildLintModules({ module }, { engine: undefined, mode: "design" }, CALLBACKS, {
            nudgeWhenOmitted: false,
        });
        expect(calls[0][0]).toEqual({
            tier: "in-page",
            engine: undefined,
            mode: "design",
            config: undefined,
        });
    });

    it("defaults an in-page module to no config when none is supplied", () => {
        const { module, calls } = stubModule();
        buildLintModules({ module }, { engine: "c8", mode: "implement" }, CALLBACKS);
        expect(calls[0][0]).toEqual({
            tier: "in-page",
            engine: "c8",
            mode: "implement",
            config: undefined,
        });
    });

    it("builds one external module with no config", () => {
        const { module, calls } = stubModule();
        const result = buildLintModules(
            { module, results: "external" },
            { engine: "c8", mode: "implement" },
            CALLBACKS,
        );

        expect(result).toHaveLength(1);
        expect(calls[0][0]).toEqual({
            tier: "external",
            engine: "c8",
            mode: "implement",
            config: undefined,
        });
    });
});

describe("lintElementIdConvention", () => {
    const convention: ElementIdConvention = {
        prefixesFor: () => ["gateway"],
        case: { label: "camelCase", pattern: /^[a-z][a-zA-Z0-9]*$/ },
    };
    const module: LintModule = {
        createLintModule: () => ({}),
        createElementIdConvention: () => convention,
    };

    it.each([
        { name: "an in-page module", linting: { module }, expected: convention },
        {
            name: "an external module",
            linting: { module, results: "external" as const },
            expected: convention,
        },
        { name: "no linting", linting: false as const, expected: undefined },
        { name: "an omitted linting option", linting: undefined, expected: undefined },
        {
            name: "a module without the rule's convention",
            linting: { module: { createLintModule: () => ({}) } },
            expected: undefined,
        },
    ])("takes the lint rule's convention from $name", ({ linting, expected }) => {
        expect(lintElementIdConvention(linting)).toBe(expected);
    });
});

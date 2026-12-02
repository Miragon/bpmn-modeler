import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BpmnlintConfig } from "@miragon/bpmn-modeler-types";

import type { LintTierInit } from "../../domain/lintTierMachine";
import type { LintCallbacks } from "../../port/lintCallbacks";
import type { LintModule } from "../../port/lintOptions";
import { type LintFeatureOptions, lint } from "./lintFeature";

// A stub `/lint` module that records what createLintModule got and returns a sentinel.
function stubModule(): { module: LintModule; calls: [LintTierInit, LintCallbacks][] } {
    const calls: [LintTierInit, LintCallbacks][] = [];
    const module: LintModule = {
        createLintModule: (tier, callbacks) => {
            calls.push([tier, callbacks]);
            return { __lintModule: true };
        },
    };
    return { module, calls };
}

const CALLBACKS: LintCallbacks = { onLintResults: vi.fn(), onLintingToggled: vi.fn() };

function modulesOf(options: Omit<LintFeatureOptions, keyof LintCallbacks>): unknown[] {
    const feature = lint({ ...CALLBACKS, ...options });
    expect(feature.id).toBe("lint");
    return [...feature.modules];
}

describe("lint", () => {
    beforeEach(() => {
        vi.spyOn(console, "info").mockImplementation(() => undefined);
    });
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("registers no module for an omitted linting option", () => {
        // The notice's once-guard is module-level, so assert the modules, not the call count.
        expect(modulesOf({ linting: undefined, engine: "c7", mode: "implement" })).toEqual([]);
        expect(modulesOf({ linting: undefined, engine: "c7", mode: "implement" })).toEqual([]);
    });

    it("logs the migration notice for an omitted linting option, once per page", async () => {
        // The once-guard is module-level, so only a fresh module shows whether it fires.
        vi.resetModules();
        const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
        const fresh = await import("./lintFeature");

        fresh.lint({ linting: undefined, engine: "c7", mode: "implement" });
        fresh.lint({ linting: undefined, engine: "c8", mode: "implement" });

        expect(info).toHaveBeenCalledOnce();
        expect(info.mock.calls[0]?.[0]).toContain(
            "linting is off because no lint module was supplied",
        );
    });

    it("logs the migration notice at most once across features", () => {
        const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
        modulesOf({ linting: undefined, engine: "c7", mode: "implement" });
        modulesOf({ linting: undefined, engine: "c8", mode: "implement" });
        expect(info.mock.calls.length).toBeLessThanOrEqual(1);
    });

    it("logs no notice for a surface that never linted implicitly (the designer)", () => {
        const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
        expect(modulesOf({ linting: undefined, mode: "design", nudgeWhenOmitted: false })).toEqual(
            [],
        );
        expect(info).not.toHaveBeenCalled();
    });

    it("registers no module for linting: false, silently", () => {
        const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
        expect(modulesOf({ linting: false, engine: "c7", mode: "implement" })).toEqual([]);
        expect(info).not.toHaveBeenCalled();
    });

    it("builds one in-page module with the engine, the mode, the config and the callbacks", () => {
        const { module, calls } = stubModule();
        const config: BpmnlintConfig = { rules: { "label-required": "warn" } };

        expect(modulesOf({ linting: { module, config }, engine: "c7", mode: "implement" })).toEqual(
            [{ __lintModule: true }],
        );
        expect(calls).toEqual([
            [{ tier: "in-page", engine: "c7", mode: "implement", config }, CALLBACKS],
        ]);
    });

    it("hands the design mode and no engine on (the designer)", () => {
        const { module, calls } = stubModule();
        modulesOf({ linting: { module }, mode: "design", nudgeWhenOmitted: false });
        expect(calls[0]?.[0]).toEqual({
            tier: "in-page",
            engine: undefined,
            mode: "design",
            config: undefined,
        });
    });

    it("builds one external module, without a config", () => {
        const { module, calls } = stubModule();

        expect(
            modulesOf({
                linting: { module, results: "external" },
                engine: "c8",
                mode: "implement",
            }),
        ).toHaveLength(1);
        expect(calls[0]?.[0]).toEqual({
            tier: "external",
            engine: "c8",
            mode: "implement",
            config: undefined,
        });
    });
});

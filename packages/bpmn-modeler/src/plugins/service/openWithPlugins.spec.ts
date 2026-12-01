import { describe, expect, it } from "vitest";

import type { BpmnFeature } from "../../kernel/domain/bpmnFeature";
import { openWithPluginsOrWithout, type PluginAttempt } from "./openWithPlugins";

const ACME: BpmnFeature = { id: "acme", modules: [{ acme: ["value", 1] }] };

class FakeSurface {
    destroyed = false;
    constructor(
        readonly withPlugins: boolean,
        readonly attempt: PluginAttempt,
    ) {}
    destroy(): void {
        this.destroyed = true;
    }
}

interface Script {
    /** Per build in order: "ok", "build" (construction throws) or "open" (the probe rejects). */
    readonly outcomes: readonly ("ok" | "build" | "open")[];
    readonly probe?: boolean;
    readonly features?: readonly BpmnFeature[];
}

function scripted({ outcomes, probe = true, features = [ACME] }: Script) {
    const log: string[] = [];
    const built: FakeSurface[] = [];
    const errors: Error[] = [];
    const outcomeOf = (index: number) => outcomes[index] ?? "ok";
    const opening = {
        build: async (attempt: PluginAttempt) => {
            const index = built.length;
            const withPlugins = attempt.plugins.length > 0;
            attempt.onWarning(`warning from build ${index + 1}`);
            log.push(`build ${index + 1}${withPlugins ? " with plugins" : ""}`);
            if (outcomeOf(index) === "build") {
                built.push(undefined as unknown as FakeSurface);
                const error = new Error(`build ${index + 1} broke`);
                errors.push(error);
                throw error;
            }
            const surface = new FakeSurface(withPlugins, attempt);
            built.push(surface);
            return surface;
        },
        ...(probe && {
            open: async (surface: FakeSurface) => {
                const index = built.indexOf(surface);
                log.push(`open ${index + 1}`);
                if (outcomeOf(index) === "open") {
                    const error = new Error(`open ${index + 1} broke`);
                    errors.push(error);
                    throw error;
                }
            },
        }),
    };
    const report = {
        onWarning: (message: string) => log.push(`report: ${message}`),
        onFallback: (error: unknown) => log.push(`fallback: ${(error as Error).message}`),
    };
    const plugins = { featuresFor: () => [...features] };
    return {
        log,
        built,
        errors,
        open: () => openWithPluginsOrWithout(plugins, "c7", opening, report),
    };
}

describe("openWithPluginsOrWithout", () => {
    it("builds once, unprobed and without holding warnings, when no plugin applies", async () => {
        const run = scripted({ outcomes: ["ok"], features: [] });

        const opened = await run.open();

        expect(run.log).toEqual(["report: warning from build 1", "build 1"]);
        expect(opened).toEqual({ surface: run.built[0], openedWithPlugins: false });
    });

    it("lets the only build's error through when no plugin applies", async () => {
        const run = scripted({ outcomes: ["build"], features: [] });

        await expect(run.open()).rejects.toThrow("build 1 broke");
    });

    it("keeps the surface with the plugins once it opened the diagram, then releases its warnings", async () => {
        const run = scripted({ outcomes: ["ok"] });

        const opened = await run.open();

        expect(run.log).toEqual(["build 1 with plugins", "open 1", "report: warning from build 1"]);
        expect(opened).toEqual({ surface: run.built[0], openedWithPlugins: true });
    });

    it("keeps an unprobed surface with the plugins when there is nothing to open", async () => {
        const run = scripted({ outcomes: ["ok"], probe: false });

        const opened = await run.open();

        expect(run.log).toEqual(["build 1 with plugins", "report: warning from build 1"]);
        expect(opened.openedWithPlugins).toBe(false);
    });

    it("builds without the plugins when they break the construction, and blames them last", async () => {
        const run = scripted({ outcomes: ["build", "ok"] });

        const opened = await run.open();

        expect(run.log).toEqual([
            "build 1 with plugins",
            "build 2",
            "report: warning from build 1",
            "report: warning from build 2",
            "fallback: build 1 broke",
        ]);
        expect(opened).toEqual({ surface: run.built[1], openedWithPlugins: false });
    });

    it("destroys the plugins' surface that failed to open the diagram before it builds without them", async () => {
        const run = scripted({ outcomes: ["open", "ok"] });

        const opened = await run.open();

        expect(run.built[0]?.destroyed).toBe(true);
        expect(run.log).toEqual([
            "build 1 with plugins",
            "open 1",
            "build 2",
            "open 2",
            "report: warning from build 1",
            "report: warning from build 2",
            "fallback: open 1 broke",
        ]);
        expect(opened.surface).toBe(run.built[1]);
    });

    it("keeps the plugins and blames nothing when the diagram fails to open without them too", async () => {
        const run = scripted({ outcomes: ["open", "open", "ok"] });

        const opened = await run.open();

        expect(run.built.slice(0, 2).map((surface) => surface.destroyed)).toEqual([true, true]);
        expect(run.log).toEqual([
            "build 1 with plugins",
            "open 1",
            "build 2",
            "open 2",
            "build 3 with plugins",
            "report: warning from build 3",
        ]);
        expect(opened).toEqual({ surface: run.built[2], openedWithPlugins: false });
    });

    it("rejects with the plain build's own error, and reports nothing, when that build fails", async () => {
        const run = scripted({ outcomes: ["build", "build"] });

        await expect(run.open()).rejects.toThrow("build 2 broke");
        expect(run.log).toEqual(["build 1 with plugins", "build 2"]);
    });

    it("drops what a discarded build warns later, and passes the kept surface's later warnings on", async () => {
        const run = scripted({ outcomes: ["open", "ok"] });
        await run.open();
        const reported = run.log.length;

        run.built[0]?.attempt.onWarning("late from the discarded surface");
        run.built[1]?.attempt.onWarning("late from the kept surface");

        expect(run.log.slice(reported)).toEqual(["report: late from the kept surface"]);
    });
});

import { afterEach, describe, expect, it, vi } from "vitest";

import type { Command, Query } from "@miragon/bpmn-modeler-shared";
import type {
    LoadedPluginFeatures,
    PluginAttempt,
} from "@miragon/bpmn-modeler/unpublished-plugins";

import { loadSurfacePlugins, pluginsWithoutHostAnswer } from "./surfacePlugins";

const mocks = vi.hoisted(() => ({ loadPluginFeatures: vi.fn() }));

vi.mock("@miragon/bpmn-modeler/unpublished-plugins", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@miragon/bpmn-modeler/unpublished-plugins")>()),
    loadPluginFeatures: mocks.loadPluginFeatures,
}));

const ACME = { id: "Acme", modules: [{ __init__: ["acme"] }] };
const asset = { name: "Acme", scriptUrl: "https://host/acme/plugin.js" };

function loaded(overrides: Partial<LoadedPluginFeatures> = {}): LoadedPluginFeatures {
    return {
        plugins: [{ name: "Acme", registrations: [] }],
        failures: [],
        ignored: [],
        modulesFor: () => ({ additionalModules: [], moddleExtensions: {} }),
        featuresFor: () => [ACME],
        ...overrides,
    };
}

function recordingHost() {
    const posted: (Command | Query)[] = [];
    return { posted, host: { postMessage: (message: Command | Query) => posted.push(message) } };
}

class FakeSurface {
    destroyed = false;
    constructor(readonly plugins: readonly unknown[]) {}
    destroy(): void {
        this.destroyed = true;
    }
}

/** Per build: "ok", "build" (construction throws) or "open" (the diagram fails to open). */
function scriptedOpening(outcomes: readonly ("ok" | "build" | "open")[]) {
    const surfaces: FakeSurface[] = [];
    const attempts: PluginAttempt[] = [];
    const opened: FakeSurface[] = [];
    return {
        surfaces,
        attempts,
        opened,
        opening: {
            build: async (attempt: PluginAttempt) => {
                attempts.push(attempt);
                if (outcomes[attempts.length - 1] === "build") {
                    throw new Error('No provider for "missing"!');
                }
                const surface = new FakeSurface(attempt.plugins);
                surfaces.push(surface);
                return surface;
            },
            open: async (surface: FakeSurface) => {
                opened.push(surface);
                if (outcomes[attempts.length - 1] === "open") {
                    throw new Error("unparsable");
                }
            },
        },
    };
}

const types = (posted: (Command | Query)[]) => posted.map((message) => message.type);

const noSinks = () => ({ onWarning: vi.fn(), onEditLost: vi.fn() });

describe("loadSurfacePlugins", () => {
    afterEach(() => {
        vi.clearAllMocks();
    });

    it("builds without plugins, unprobed, and never runs the loader when the host sends none", async () => {
        const { host, posted } = recordingHost();
        const run = scriptedOpening(["ok"]);
        const sinks = { onWarning: vi.fn(), onEditLost: vi.fn() };
        const lost = {
            warning: "Stopped acme.fix after it failed: broke",
            edit: "command",
            reason: "commandFailed",
        } as const;

        const plugins = await loadSurfacePlugins([], host);
        await plugins.open("c7", run.opening, sinks);
        run.attempts[0]?.onWarning("live");
        run.attempts[0]?.onEditLost(lost);

        expect(run.attempts.map(({ plugins }) => plugins)).toEqual([[]]);
        expect(run.opened).toEqual([]);
        expect(sinks.onWarning).toHaveBeenCalledExactlyOnceWith("live");
        expect(sinks.onEditLost).toHaveBeenCalledExactlyOnceWith(lost);
        expect(mocks.loadPluginFeatures).not.toHaveBeenCalled();
        expect(posted).toEqual([]);
    });

    it("tells the host which plugins could not be loaded", async () => {
        mocks.loadPluginFeatures.mockResolvedValue(
            loaded({ failures: [{ plugin: "Broken", reason: "boom" }] }),
        );
        const { host, posted } = recordingHost();

        await loadSurfacePlugins([asset], host);

        expect(mocks.loadPluginFeatures).toHaveBeenCalledExactlyOnceWith([asset]);
        expect(posted).toEqual([
            expect.objectContaining({
                type: "LogWarningCommand",
                message: 'BPMN plugin "Broken" left out: boom',
            }),
            expect.objectContaining({
                type: "ShowInfoCommand",
                message:
                    "A BPMN plugin could not be loaded and is left out. See the log for details.",
            }),
        ]);
    });

    it.each([
        { name: "the construction", outcomes: ["build", "ok"] as const },
        { name: "the first import", outcomes: ["open", "ok"] as const },
    ])(
        "opens without the plugins and tells the host when they break $name",
        async ({ outcomes }) => {
            mocks.loadPluginFeatures.mockResolvedValue(loaded());
            const { host, posted } = recordingHost();
            const run = scriptedOpening(outcomes);
            const plugins = await loadSurfacePlugins([asset], host);

            const surface = await plugins.open("c7", run.opening, noSinks());

            expect(run.attempts.map(({ plugins }) => plugins)).toEqual([[ACME], []]);
            expect(surface).toBe(run.surfaces.at(-1));
            expect(types(posted)).toEqual(["LogWarningCommand", "ShowInfoCommand"]);
        },
    );

    it("keeps the plugins and tells the host nothing when the diagram fails without them too", async () => {
        mocks.loadPluginFeatures.mockResolvedValue(loaded());
        const { host, posted } = recordingHost();
        const run = scriptedOpening(["open", "open", "ok"]);
        const plugins = await loadSurfacePlugins([asset], host);

        const surface = await plugins.open("c7", run.opening, noSinks());

        expect(run.attempts.map(({ plugins }) => plugins)).toEqual([[ACME], [], [ACME]]);
        expect(surface).toBe(run.surfaces[2]);
        expect(posted).toEqual([]);
    });

    it("probes every build, since a switch carries edits an earlier probe never opened", async () => {
        mocks.loadPluginFeatures.mockResolvedValue(loaded());
        const { host } = recordingHost();
        const plugins = await loadSurfacePlugins([asset], host);
        const first = scriptedOpening(["ok"]);
        const again = scriptedOpening(["ok"]);

        await plugins.open("c7", first.opening, noSinks());
        await plugins.open("c7", again.opening, noSinks());

        expect([first.opened.length, again.opened.length]).toEqual([1, 1]);
    });
});

describe("pluginsWithoutHostAnswer", () => {
    it("builds without plugins and only logs that the host did not answer", async () => {
        const { host, posted } = recordingHost();
        const run = scriptedOpening(["ok"]);

        await pluginsWithoutHostAnswer(host).open("c7", run.opening, noSinks());

        expect(run.attempts.map(({ plugins }) => plugins)).toEqual([[]]);
        expect(types(posted)).toEqual(["LogWarningCommand"]);
    });
});

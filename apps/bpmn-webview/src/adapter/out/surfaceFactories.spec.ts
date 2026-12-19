import { afterEach, describe, expect, it, vi } from "vitest";

import type { ClipboardOptions, LintModule, ModelerCapabilities } from "@miragon/bpmn-modeler";
import type { SurfaceFactories } from "@miragon/bpmn-modeler/mode";
import type { LostEditReport } from "@miragon/bpmn-modeler/unpublished";
import type { PluginReportSinks } from "@miragon/bpmn-modeler/unpublished-plugins";
import type { Command, Query } from "@miragon/bpmn-modeler-shared";
import type { BpmnModelerSetting } from "@miragon/bpmn-modeler-types";

import type { Engine } from "@miragon/bpmn-modeler-types";

import { HostModelerState } from "../../domain/hostModelerState";
import { createSurfaceFactories } from "./surfaceFactories";
import type { SurfacePlugins } from "./surfacePlugins";

const mocks = vi.hoisted(() => ({
    createViewer: vi.fn(),
    createDesigner: vi.fn(),
    createModeler: vi.fn(),
    createElementIdConvention: vi.fn((options?: object) => ({ convention: options })),
}));

vi.mock("./surfaceModules", () => ({
    loadViewerModule: async () => ({ createViewer: mocks.createViewer }),
    loadDesignerModule: async () => ({ createDesigner: mocks.createDesigner }),
    loadModelerModule: async () => ({ createModeler: mocks.createModeler }),
    loadLintModule: async () => ({ createElementIdConvention: mocks.createElementIdConvention }),
}));

const settings = (favouriteBpmnElements: string[]): BpmnModelerSetting => ({
    alignToOrigin: true,
    showTransactionBoundaries: false,
    colorTheme: "light",
    favouriteBpmnElements,
});

const lintOptions = {
    linting: { results: "external" as const, module: {} as LintModule },
    onLintResults: vi.fn(),
    onLintingToggled: vi.fn(),
};

const capabilities: ModelerCapabilities = {
    modelNavigation: { navigateToReferencedModel: vi.fn() } as never,
    definitionSearch: { search: vi.fn() } as never,
    codeLink: { navigateToImplementation: vi.fn() } as never,
};

const clipboard = { bridge: {} } as unknown as ClipboardOptions;

function factoriesWith(
    hostModelerState = new HostModelerState(),
    plugins: Promise<SurfacePlugins> | undefined = undefined,
    openElementIdReview: (() => void) | undefined = undefined,
    diagramToOpen: (() => { content: string | undefined } | undefined) | undefined = undefined,
) {
    const posted: (Command | Query)[] = [];
    const propertiesPanelParent = document.createElement("div");
    const extraModules = [{ __init__: [] }];
    const onModelerModeChanged = vi.fn();
    const surfaces = createSurfaceFactories(
        { postMessage: (message) => posted.push(message) },
        {
            propertiesPanelParent,
            capabilities,
            extraModules,
            plugins,
            clipboard,
            lintBridge: { surfaceOptions: async () => lintOptions },
            hostModelerState,
            openElementIdReview,
            onModelerModeChanged,
            diagramToOpen,
        },
    );
    return {
        posted,
        surfaces,
        hostModelerState,
        propertiesPanelParent,
        extraModules,
        onModelerModeChanged,
    };
}

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((onResolve) => {
        resolve = onResolve;
    });
    return { promise, resolve };
}

const container = document.createElement("div");

describe("createSurfaceFactories", () => {
    afterEach(() => {
        vi.clearAllMocks();
    });

    it("builds the readonly viewer with model navigation as its only capability", async () => {
        const viewer = { name: "viewer" };
        mocks.createViewer.mockResolvedValue(viewer);
        const { surfaces, propertiesPanelParent, extraModules } = factoriesWith();

        const built = await surfaces.view!({ container, engine: "c7", theme: "dark" });

        expect(built).toBe(viewer);
        expect(mocks.createViewer).toHaveBeenCalledExactlyOnceWith(container, {
            theme: "dark",
            propertiesPanel: { parent: propertiesPanelParent },
            capabilities: { modelNavigation: capabilities.modelNavigation },
            additionalModules: extraModules,
        });
    });

    it("builds the designer with the host favourites, ID settings, clipboard and lint options", async () => {
        const designer = { setFavouriteBpmnElements: vi.fn(), setElementIdSettings: vi.fn() };
        mocks.createDesigner.mockResolvedValue(designer);
        const hostModelerState = new HostModelerState();
        hostModelerState.rememberSettings({
            ...settings(["bpmn:UserTask"]),
            elementIdsFollowName: true,
        });
        const { surfaces, propertiesPanelParent, extraModules } = factoriesWith(hostModelerState);

        await surfaces.design!({ container, engine: undefined, theme: "light" });

        expect(mocks.createDesigner).toHaveBeenCalledExactlyOnceWith(container, {
            theme: "light",
            favouriteBpmnElements: ["bpmn:UserTask"],
            elementIdSettings: { followName: true, convention: { convention: undefined } },
            propertiesPanel: { parent: propertiesPanelParent },
            clipboard,
            capabilities: {
                modelNavigation: capabilities.modelNavigation,
                definitionSearch: capabilities.definitionSearch,
            },
            additionalModules: extraModules,
            plugins: [],
            onWarning: expect.any(Function),
            onEditLost: expect.any(Function),
            ...lintOptions,
        });
        expect(designer.setFavouriteBpmnElements).not.toHaveBeenCalled();
        expect(designer.setElementIdSettings).not.toHaveBeenCalled();
    });

    it("hands the designer settings the host pushed while it initialised", async () => {
        const designer = { setFavouriteBpmnElements: vi.fn(), setElementIdSettings: vi.fn() };
        const creation = deferred<typeof designer>();
        mocks.createDesigner.mockReturnValue(creation.promise);
        const { surfaces, hostModelerState } = factoriesWith();

        const built = surfaces.design!({ container, engine: undefined, theme: "light" });
        await vi.waitFor(() => expect(mocks.createDesigner).toHaveBeenCalled());
        hostModelerState.rememberSettings({
            ...settings(["bpmn:ServiceTask"]),
            elementIdsFollowName: true,
        });
        creation.resolve(designer);
        await built;

        expect(designer.setFavouriteBpmnElements).toHaveBeenCalledExactlyOnceWith([
            "bpmn:ServiceTask",
        ]);
        expect(designer.setElementIdSettings).toHaveBeenCalledExactlyOnceWith({ followName: true });
    });

    it("builds the designer's convention from the lint rule options the host sent", async () => {
        mocks.createDesigner.mockResolvedValue({
            setFavouriteBpmnElements: vi.fn(),
            setElementIdSettings: vi.fn(),
        });
        const hostModelerState = new HostModelerState();
        hostModelerState.rememberElementIdConvention({ case: "snake_case" });
        const { surfaces } = factoriesWith(hostModelerState);

        await surfaces.design!({ container, engine: undefined, theme: "light" });

        expect(mocks.createDesigner.mock.calls[0]![1].elementIdSettings.convention).toEqual({
            convention: { case: "snake_case" },
        });
    });

    it("hands a surface the lint rule options the host sent while it initialised", async () => {
        const designer = { setFavouriteBpmnElements: vi.fn(), setElementIdSettings: vi.fn() };
        const creation = deferred<typeof designer>();
        mocks.createDesigner.mockReturnValue(creation.promise);
        const { surfaces, hostModelerState } = factoriesWith();

        const built = surfaces.design!({ container, engine: undefined, theme: "light" });
        await vi.waitFor(() => expect(mocks.createDesigner).toHaveBeenCalled());
        hostModelerState.rememberElementIdConvention({ case: "PascalCase" });
        creation.resolve(designer);
        await built;

        expect(designer.setElementIdSettings).toHaveBeenCalledExactlyOnceWith({
            convention: { convention: { case: "PascalCase" } },
        });
    });

    it("refuses to build the modeler for an untagged model", async () => {
        const { surfaces } = factoriesWith();

        await expect(
            surfaces.implement!({
                container,
                engine: undefined as never,
                theme: "light",
                mode: "implement",
            }),
        ).rejects.toThrow("implement surface requires a tagged model");
        expect(mocks.createModeler).not.toHaveBeenCalled();
    });

    it("builds the modeler with the host settings and every capability", async () => {
        const modeler = { setSettings: vi.fn(), setElementIdSettings: vi.fn() };
        mocks.createModeler.mockResolvedValue(modeler);
        const hostModelerState = new HostModelerState();
        hostModelerState.rememberSettings(settings([]));
        const { surfaces, propertiesPanelParent, extraModules } = factoriesWith(hostModelerState);

        await surfaces.implement!({ container, engine: "c8", theme: "dark", mode: "design" });

        expect(mocks.createModeler).toHaveBeenCalledExactlyOnceWith(
            container,
            expect.objectContaining({
                engine: "c8",
                mode: "design",
                theme: "dark",
                settings: settings([]),
                propertiesPanel: { parent: propertiesPanelParent },
                additionalModules: extraModules,
                clipboard,
                capabilities,
                ...lintOptions,
                handleGlobalEscape: true,
            }),
        );
        expect(modeler.setSettings).not.toHaveBeenCalled();
        expect(modeler.setElementIdSettings).toHaveBeenCalledExactlyOnceWith({
            convention: { convention: undefined },
        });
    });

    it("hands the designer and the modeler the host's own element ID review", async () => {
        const openElementIdReview = vi.fn();
        const modeler = { setSettings: vi.fn(), setElementIdSettings: vi.fn() };
        mocks.createModeler.mockResolvedValue(modeler);
        mocks.createDesigner.mockResolvedValue({
            setFavouriteBpmnElements: vi.fn(),
            setElementIdSettings: vi.fn(),
        });
        const { surfaces } = factoriesWith(undefined, undefined, openElementIdReview);

        await surfaces.design!({ container, engine: undefined, theme: "light" });
        await surfaces.implement!({ container, engine: "c7", theme: "light", mode: "implement" });

        expect(mocks.createDesigner.mock.calls[0]![1].elementIdSettings.openReview).toBe(
            openElementIdReview,
        );
        expect(modeler.setElementIdSettings).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ openReview: openElementIdReview }),
        );
    });

    it("routes the modeler's warnings and mode toggles", async () => {
        mocks.createModeler.mockResolvedValue({
            setSettings: vi.fn(),
            setElementIdSettings: vi.fn(),
        });
        const { posted, surfaces, onModelerModeChanged } = factoriesWith();

        await surfaces.implement!({ container, engine: "c7", theme: "light", mode: "implement" });
        const options = mocks.createModeler.mock.calls[0][1];
        options.onWarning("unknown element");
        options.onModeChanged("design");

        expect(posted).toEqual([
            expect.objectContaining({ type: "LogWarningCommand", message: "unknown element" }),
        ]);
        expect(onModelerModeChanged).toHaveBeenCalledExactlyOnceWith("design");
    });

    it.each([
        {
            surface: "design",
            build: (surfaces: SurfaceFactories) =>
                surfaces.design!({ container, engine: undefined, theme: "light" }),
            created: () => mocks.createDesigner,
        },
        {
            surface: "implement",
            build: (surfaces: SurfaceFactories) =>
                surfaces.implement!({ container, engine: "c7", theme: "light", mode: "implement" }),
            created: () => mocks.createModeler,
        },
    ])(
        "posts each edit the $surface surface lost as one warning that carries the loss",
        async ({ build, created }) => {
            const handle = { setSettings: vi.fn(), setElementIdSettings: vi.fn() };
            mocks.createModeler.mockResolvedValue(handle);
            mocks.createDesigner.mockResolvedValue(handle);
            const { posted, surfaces } = factoriesWith();
            await build(surfaces);
            const options = created().mock.calls[0][1];

            options.onEditLost({
                warning:
                    'Dropped "Ship it" typed into the label of Task_1: the re-imported diagram changed that label',
                edit: "labelEdit",
                reason: "outsideChange",
                elementId: "Task_1",
                elementName: "Check order",
                text: "Ship it",
            });

            expect(JSON.parse(JSON.stringify(posted))).toEqual([
                {
                    type: "LogWarningCommand",
                    message:
                        'Dropped "Ship it" typed into the label of Task_1: the re-imported diagram changed that label',
                    lostEdit: {
                        edit: "labelEdit",
                        reason: "outsideChange",
                        elementId: "Task_1",
                        elementName: "Check order",
                        text: "Ship it",
                    },
                },
            ]);
        },
    );

    it("posts the modeler's template rejections as log lines before one notice", async () => {
        mocks.createModeler.mockResolvedValue({
            setSettings: vi.fn(),
            setElementIdSettings: vi.fn(),
        });
        const { posted, surfaces } = factoriesWith();

        await surfaces.implement!({ container, engine: "c7", theme: "light", mode: "implement" });
        const options = mocks.createModeler.mock.calls[0][1];
        options.onElementTemplatesErrors([new Error("bad"), "worse"]);
        options.onElementTemplatesErrors([]);

        expect(posted).toEqual([
            expect.objectContaining({
                type: "LogWarningCommand",
                message: "Element template rejected: bad",
            }),
            expect.objectContaining({
                type: "LogWarningCommand",
                message: "Element template rejected: worse",
            }),
            expect.objectContaining({
                type: "ShowInfoCommand",
                message:
                    "2 element templates were rejected and are ignored. See the log for details.",
            }),
        ]);
    });

    it("applies settings the host pushed while the modeler initialised", async () => {
        const modeler = { setSettings: vi.fn(), setElementIdSettings: vi.fn() };
        const creation = deferred<typeof modeler>();
        mocks.createModeler.mockReturnValue(creation.promise);
        const { surfaces, hostModelerState } = factoriesWith();

        const built = surfaces.implement!({
            container,
            engine: "c7",
            theme: "light",
            mode: "implement",
        });
        await vi.waitFor(() => expect(mocks.createModeler).toHaveBeenCalled());
        hostModelerState.rememberSettings(settings(["bpmn:ScriptTask"]));
        creation.resolve(modeler);
        await built;

        expect(mocks.createModeler.mock.calls[0][1].settings).toBeUndefined();
        expect(modeler.setSettings).toHaveBeenCalledExactlyOnceWith(settings(["bpmn:ScriptTask"]));
    });

    describe("plugins", () => {
        const neutral = { id: "neutral", modules: [{ __init__: ["neutral"] }] };
        const platform = { id: "platform", modules: [{ __init__: ["platform"] }] };
        const builtEngines: (Engine | undefined)[] = [];
        const probes: unknown[] = [];
        const plugins: SurfacePlugins = {
            open: (engine, opening, sinks) => {
                builtEngines.push(engine);
                if (opening.open) {
                    probes.push(opening.open);
                }
                return opening.build({
                    plugins: engine ? [neutral, platform] : [neutral],
                    ...sinks,
                });
            },
        };

        afterEach(() => {
            builtEngines.length = 0;
            probes.length = 0;
        });

        it("leaves the readonly viewer without plugins", async () => {
            mocks.createViewer.mockResolvedValue({});
            const { surfaces, extraModules } = factoriesWith(undefined, Promise.resolve(plugins));

            await surfaces.view!({ container, engine: "c7", theme: "light" });

            expect(mocks.createViewer.mock.calls[0][1].additionalModules).toEqual(extraModules);
            expect(builtEngines).toEqual([]);
        });

        it("gives an untagged model's designer only the engine-neutral plugins", async () => {
            mocks.createDesigner.mockResolvedValue({ setFavouriteBpmnElements: vi.fn() });
            const { surfaces, extraModules } = factoriesWith(undefined, Promise.resolve(plugins));

            await surfaces.design!({ container, engine: undefined, theme: "light" });

            expect(builtEngines).toEqual([undefined]);
            expect(mocks.createDesigner.mock.calls[0][1]).toMatchObject({
                additionalModules: extraModules,
                plugins: [neutral],
            });
        });

        it("gives a tagged model's modeler its engine's plugins too", async () => {
            mocks.createModeler.mockResolvedValue({
                setSettings: vi.fn(),
                setElementIdSettings: vi.fn(),
            });
            const { surfaces, extraModules } = factoriesWith(undefined, Promise.resolve(plugins));

            await surfaces.implement!({
                container,
                engine: "c7",
                theme: "light",
                mode: "implement",
            });

            expect(builtEngines).toEqual(["c7"]);
            expect(mocks.createModeler.mock.calls[0][1]).toMatchObject({
                additionalModules: extraModules,
                plugins: [neutral, platform],
            });
        });

        it("probes the plugins with the document about to open, and only when there is one", async () => {
            mocks.createModeler.mockResolvedValue({
                setSettings: vi.fn(),
                setElementIdSettings: vi.fn(),
            });
            const reloadDiagram = vi.fn(async () => ({ warnings: [] }));
            const toOpen: { file?: { content: string | undefined } } = {};
            const { surfaces } = factoriesWith(
                undefined,
                Promise.resolve(plugins),
                undefined,
                () => toOpen.file,
            );

            await surfaces.implement!({
                container,
                engine: "c7",
                theme: "light",
                mode: "implement",
            });
            toOpen.file = { content: "<definitions />" };
            await surfaces.implement!({
                container,
                engine: "c7",
                theme: "light",
                mode: "implement",
            });
            const [probe] = probes as ((surface: unknown) => Promise<unknown>)[];
            await probe?.({ reloadDiagram });

            expect(probes).toHaveLength(1);
            expect(reloadDiagram).toHaveBeenCalledExactlyOnceWith("<definitions />");
        });

        it.each([
            { name: "an emptied document", content: "" },
            { name: "a missing text", content: undefined },
        ])("probes no plugin with $name, which has nothing to open", async ({ content }) => {
            mocks.createModeler.mockResolvedValue({
                setSettings: vi.fn(),
                setElementIdSettings: vi.fn(),
            });
            const { surfaces } = factoriesWith(
                undefined,
                Promise.resolve(plugins),
                undefined,
                () => ({
                    content,
                }),
            );

            await surfaces.implement!({
                container,
                engine: "c7",
                theme: "light",
                mode: "implement",
            });

            expect(builtEngines).toEqual(["c7"]);
            expect(probes).toEqual([]);
        });

        it.each([
            {
                surface: "design",
                build: (surfaces: SurfaceFactories) =>
                    surfaces.design!({ container, engine: undefined, theme: "light" }),
                created: () => mocks.createDesigner,
            },
            {
                surface: "implement",
                build: (surfaces: SurfaceFactories) =>
                    surfaces.implement!({
                        container,
                        engine: "c7",
                        theme: "light",
                        mode: "implement",
                    }),
                created: () => mocks.createModeler,
            },
        ])(
            "hands the $surface surface's lost edits to its plugin attempt, which holds them until the surface is kept",
            async ({ build, created }) => {
                const handle = { setSettings: vi.fn(), setElementIdSettings: vi.fn() };
                mocks.createModeler.mockResolvedValue(handle);
                mocks.createDesigner.mockResolvedValue(handle);
                const held: LostEditReport[] = [];
                let keptSinks: PluginReportSinks | undefined;
                const holding: SurfacePlugins = {
                    open: (_engine, opening, sinks) => {
                        keptSinks = sinks;
                        return opening.build({
                            plugins: [],
                            onWarning: vi.fn(),
                            onEditLost: (lost) => held.push(lost),
                        });
                    },
                };
                const { posted, surfaces } = factoriesWith(undefined, Promise.resolve(holding));
                await build(surfaces);
                const lost: LostEditReport = {
                    warning: "Stopped acme.fix after it failed: broke",
                    edit: "command",
                    reason: "commandFailed",
                    elementId: "StartEvent_1",
                };

                created().mock.calls[0][1].onEditLost(lost);
                expect(held).toEqual([lost]);
                expect(posted).toEqual([]);

                keptSinks?.onEditLost(lost);
                expect(JSON.parse(JSON.stringify(posted))).toEqual([
                    {
                        type: "LogWarningCommand",
                        message: lost.warning,
                        lostEdit: {
                            edit: "command",
                            reason: "commandFailed",
                            elementId: "StartEvent_1",
                        },
                    },
                ]);
            },
        );

        it("builds an editable surface only once the plugins have loaded", async () => {
            mocks.createModeler.mockResolvedValue({
                setSettings: vi.fn(),
                setElementIdSettings: vi.fn(),
            });
            const pluginsLoaded = deferred<SurfacePlugins>();
            const { surfaces } = factoriesWith(undefined, pluginsLoaded.promise);

            const built = surfaces.implement!({
                container,
                engine: "c7",
                theme: "light",
                mode: "implement",
            });
            await Promise.resolve();
            await Promise.resolve();
            expect(mocks.createModeler).not.toHaveBeenCalled();

            pluginsLoaded.resolve(plugins);
            await built;

            expect(mocks.createModeler).toHaveBeenCalledOnce();
        });
    });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { LayoutOutcome } from "@miragon/bpmn-modeler";
import { PropertiesPanelUiStateAdapter } from "@miragon/bpmn-modeler-editor-chrome";
import {
    type Command,
    isMessageOfType,
    type MessageOfType,
    type ProtocolMessageType,
    type Query,
} from "@miragon/bpmn-modeler-shared";

import type { SurfaceHandle } from "../../domain/surface";
import type { WebviewState } from "../../port/webviewState";
import { createSurfaceBinder } from "./surfaceBinding";

const mocks = vi.hoisted(() => ({ stateManagerCreated: vi.fn() }));

vi.mock("../../service/state", () => ({
    WebviewStateManager: class {
        constructor(...args: unknown[]) {
            mocks.stateManagerCreated(this, ...args);
        }
    },
}));

function createHost() {
    const posted: (Command | Query)[] = [];
    return {
        posted,
        getState: vi.fn((): WebviewState | undefined => undefined),
        setState: vi.fn(),
        updateState: vi.fn(),
        postMessage: vi.fn((message: Command | Query) => {
            posted.push(message);
        }),
    };
}

const postedOfType = <TType extends ProtocolMessageType>(
    posted: (Command | Query)[],
    type: TType,
) => posted.filter((message): message is MessageOfType<TType> => isMessageOfType(message, type));

// The event bus stays reachable so a subscription by event name is observable.
function fakeEditableSurface() {
    const eventBus = { on: vi.fn() };
    const commandStackListeners: (() => void)[] = [];
    const formattedListeners: ((outcome: LayoutOutcome) => void)[] = [];
    const surface = {
        newDiagram: vi.fn(),
        applyLintResults: vi.fn(),
        formatDiagram: vi.fn(),
        onCommandStackChanged: vi.fn((listener: () => void) => {
            commandStackListeners.push(listener);
            return () => {};
        }),
        onFormatted: vi.fn((listener: (outcome: LayoutOutcome) => void) => {
            formattedListeners.push(listener);
            return () => {};
        }),
        getService: vi.fn(() => eventBus),
    };
    return {
        surface,
        eventBus,
        changeCommandStack: () => commandStackListeners.forEach((listener) => listener()),
        announceFormatted: (outcome: LayoutOutcome) =>
            formattedListeners.forEach((listener) => listener(outcome)),
    };
}

function fakeModeler() {
    const { surface, ...editable } = fakeEditableSurface();
    let definitions: object = {};
    const modeler = { ...surface, setMode: vi.fn(), getDefinitions: vi.fn(() => definitions) };
    return {
        ...editable,
        modeler,
        setDefinitions: (next: object) => {
            definitions = next;
        },
    };
}

function fakeDesigner() {
    const { surface, ...editable } = fakeEditableSurface();
    return { ...editable, designer: surface };
}

const EDITABLE_SURFACES = [
    {
        surface: "modeler",
        engine: "c8" as const,
        fake: () => {
            const { modeler, ...fake } = fakeModeler();
            return { handle: modeler, ...fake };
        },
    },
    {
        surface: "designer",
        engine: undefined,
        fake: () => {
            const { designer, ...fake } = fakeDesigner();
            return { handle: designer, ...fake };
        },
    },
];

const fakeViewer = () => ({ loadDiagram: vi.fn(), getService: vi.fn() });

const scriptTaskDefinitions = {
    rootElements: [
        {
            $type: "bpmn:Process",
            flowElements: [{ $type: "bpmn:ScriptTask", id: "Task_1", resultVariable: "total" }],
        },
    ],
};

const scripting = { openScriptEditor: vi.fn(), scriptSourceChanged: vi.fn() };

function binderFor({
    engine = "c7",
    capabilities = { scripting },
}: {
    engine?: "c7" | "c8" | undefined;
    capabilities?: { scripting?: typeof scripting };
} = {}) {
    const host = createHost();
    const session = { scheduleSync: vi.fn(), isReloadingForEngine: false };
    const elementTemplatesReply = { done: vi.fn() };
    const elementIdReview = { refresh: vi.fn() };
    const panelRoot = document.createElement("div");
    const binder = createSurfaceBinder(host, {
        session,
        panelRoot,
        engine,
        capabilities,
        elementTemplatesReply,
        elementIdReview,
    });
    return { host, session, elementTemplatesReply, elementIdReview, panelRoot, binder };
}

const asSurface = (handle: object) => handle as unknown as SurfaceHandle;

function scrollContainerIn(panelRoot: HTMLElement): HTMLElement {
    const container = document.createElement("div");
    container.className = "bio-properties-panel-scroll-container";
    panelRoot.appendChild(container);
    return container;
}

// The panel debounces its scroll writes by 100 ms.
function scrollTo(container: HTMLElement, position: number): void {
    Object.defineProperty(container, "scrollTop", { value: position, configurable: true });
    container.dispatchEvent(new Event("scroll"));
    vi.advanceTimersByTime(100);
}

describe("createSurfaceBinder", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.clearAllMocks();
    });

    describe("bindSurface", () => {
        it.each(EDITABLE_SURFACES)(
            "syncs every command stack change of the $surface to the host",
            ({ engine, fake }) => {
                const { session, binder } = binderFor({ engine });
                const { handle, changeCommandStack } = fake();

                binder.bindSurface(asSurface(handle));
                changeCommandStack();

                expect(session.scheduleSync).toHaveBeenCalledOnce();
            },
        );

        it.each(EDITABLE_SURFACES)(
            "lists the host's element ID review again after each change of the $surface",
            ({ engine, fake }) => {
                const { elementIdReview, binder } = binderFor({ engine });
                const { handle, changeCommandStack } = fake();

                binder.bindSurface(asSurface(handle));
                changeCommandStack();

                expect(elementIdReview.refresh).toHaveBeenCalledOnce();
            },
        );

        it.each(EDITABLE_SURFACES)(
            "reports every format outcome the $surface announces",
            ({ engine, fake }) => {
                const { host, binder } = binderFor({ engine });
                const { handle, announceFormatted } = fake();

                binder.bindSurface(asSurface(handle));
                announceFormatted({
                    status: "failed",
                    diagnostics: [{ message: "lane overlap", elementId: "Task_1" }],
                    code: "ENGINE_FAILED",
                    message: "could not lay out",
                });

                expect(postedOfType(host.posted, "DiagramFormattedCommand")).toEqual([
                    expect.objectContaining({
                        status: "failed",
                        diagnostics: [{ message: "lane overlap", elementId: "Task_1" }],
                        code: "ENGINE_FAILED",
                        message: "could not lay out",
                    }),
                ]);
            },
        );

        it.each(EDITABLE_SURFACES)(
            "subscribes to no event of the $surface by its event name",
            ({ engine, fake }) => {
                const { binder } = binderFor({ engine });
                const { handle, eventBus } = fake();

                binder.bindSurface(asSurface(handle));

                expect(eventBus.on).not.toHaveBeenCalled();
            },
        );

        it("subscribes nothing on the readonly viewer", () => {
            const { host, session, binder } = binderFor();
            const viewer = fakeViewer();

            binder.bindSurface(asSurface(viewer));
            vi.runAllTimers();

            expect(viewer.getService).not.toHaveBeenCalled();
            expect(session.scheduleSync).not.toHaveBeenCalled();
            expect(host.postMessage).not.toHaveBeenCalled();
        });

        it("builds the state manager over the host's state, the surface and the panel", () => {
            const { host, binder } = binderFor();
            const viewer = fakeViewer();

            const binding = binder.bindSurface(asSurface(viewer));
            const [, stateStore] = mocks.stateManagerCreated.mock.calls[0];
            stateStore.merge({ mode: "view" });

            expect(mocks.stateManagerCreated).toHaveBeenCalledExactlyOnceWith(
                binding.stateManager,
                expect.objectContaining({ read: expect.any(Function) }),
                viewer,
                expect.any(PropertiesPanelUiStateAdapter),
            );
            expect(host.updateState).toHaveBeenCalledExactlyOnceWith({ mode: "view" });
        });

        it("persists only the scrolling of the panel within the panel root", () => {
            const { host, panelRoot, binder } = binderFor();
            const scroll = scrollContainerIn(panelRoot);
            const foreignScroll = scrollContainerIn(document.createElement("div"));

            binder.bindSurface(asSurface(fakeViewer()));
            const [, , , panelUiState] = mocks.stateManagerCreated.mock.calls[0];
            panelUiState.startPersisting();
            scrollTo(foreignScroll, 99);
            scrollTo(scroll, 42);

            expect(host.updateState).toHaveBeenCalledExactlyOnceWith({ panelScroll: 42 });
        });

        it("seeds the C7 process variables and publishes them again after a change", async () => {
            const { host, binder } = binderFor();
            const { modeler, changeCommandStack, setDefinitions } = fakeModeler();

            binder.bindSurface(asSurface(modeler));
            await vi.advanceTimersByTimeAsync(300);
            setDefinitions(scriptTaskDefinitions);
            changeCommandStack();
            await vi.advanceTimersByTimeAsync(300);

            expect(postedOfType(host.posted, "UpdateScriptVariablesCommand")).toEqual([
                expect.objectContaining({ variables: [] }),
                expect.objectContaining({
                    variables: [expect.objectContaining({ name: "total" })],
                }),
            ]);
        });

        it("drops the variable publish still pending when the binding is disposed", async () => {
            const { host, binder } = binderFor();
            const { modeler } = fakeModeler();

            binder.bindSurface(asSurface(modeler)).dispose();
            await vi.advanceTimersByTimeAsync(300);

            expect(modeler.getDefinitions).not.toHaveBeenCalled();
            expect(postedOfType(host.posted, "UpdateScriptVariablesCommand")).toEqual([]);
        });

        it("leaves the next surface's pending publish to the next binding", async () => {
            const { host, binder } = binderFor();
            const first = fakeModeler();
            const second = fakeModeler();

            const firstBinding = binder.bindSurface(asSurface(first.modeler));
            binder.bindSurface(asSurface(second.modeler));
            firstBinding.dispose();
            await vi.advanceTimersByTimeAsync(300);

            expect(first.modeler.getDefinitions).not.toHaveBeenCalled();
            expect(second.modeler.getDefinitions).toHaveBeenCalledOnce();
            expect(postedOfType(host.posted, "UpdateScriptVariablesCommand")).toHaveLength(1);
        });

        it("stops publishing process variables once an engine reload began", async () => {
            const { host, session, binder } = binderFor();
            const { modeler, changeCommandStack } = fakeModeler();

            binder.bindSurface(asSurface(modeler));
            session.isReloadingForEngine = true;
            changeCommandStack();
            await vi.advanceTimersByTimeAsync(300);

            expect(modeler.getDefinitions).not.toHaveBeenCalled();
            expect(postedOfType(host.posted, "UpdateScriptVariablesCommand")).toEqual([]);
        });

        it.each([
            ["a Camunda 8 modeler", { engine: "c8" as const }],
            ["a modeler without the scripting port", { capabilities: {} }],
        ])("publishes no process variables for %s", async (_label, options) => {
            const { host, binder } = binderFor(options);
            const { modeler, changeCommandStack } = fakeModeler();

            const binding = binder.bindSurface(asSurface(modeler));
            changeCommandStack();
            await vi.advanceTimersByTimeAsync(300);
            binding.dispose();

            expect(modeler.onCommandStackChanged).toHaveBeenCalledOnce();
            expect(modeler.getDefinitions).not.toHaveBeenCalled();
            expect(postedOfType(host.posted, "UpdateScriptVariablesCommand")).toEqual([]);
        });
    });

    describe("requestSurfaceResources", () => {
        it("asks for the element templates and the lint config of a modeler", () => {
            const { host, elementTemplatesReply, binder } = binderFor();

            binder.requestSurfaceResources(asSurface(fakeModeler().modeler));

            expect(host.posted.map((message) => message.type)).toEqual([
                "GetElementTemplatesCommand",
                "GetBpmnlintConfigCommand",
            ]);
            expect(elementTemplatesReply.done).not.toHaveBeenCalled();
        });

        it("settles the templates reply for a designer, which lints but takes no templates", () => {
            const { host, elementTemplatesReply, binder } = binderFor({ engine: undefined });

            binder.requestSurfaceResources(asSurface(fakeDesigner().designer));

            expect(host.posted.map((message) => message.type)).toEqual([
                "GetBpmnlintConfigCommand",
            ]);
            expect(elementTemplatesReply.done).toHaveBeenCalledExactlyOnceWith(undefined);
        });

        it("asks the host for nothing on the readonly viewer", () => {
            const { host, elementTemplatesReply, binder } = binderFor();

            binder.requestSurfaceResources(asSurface(fakeViewer()));

            expect(host.postMessage).not.toHaveBeenCalled();
            expect(elementTemplatesReply.done).toHaveBeenCalledExactlyOnceWith(undefined);
        });

        it.each([
            { surface: "modeler", handle: () => fakeModeler().modeler },
            { surface: "viewer", handle: fakeViewer },
        ])("lists the host's element ID review again for a new $surface", ({ handle }) => {
            const { elementIdReview, binder } = binderFor();

            binder.requestSurfaceResources(asSurface(handle()));

            expect(elementIdReview.refresh).toHaveBeenCalledOnce();
        });
    });
});

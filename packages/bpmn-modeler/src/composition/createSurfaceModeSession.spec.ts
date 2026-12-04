import { describe, expect, expectTypeOf, it, vi } from "vitest";
import type { SurfaceMode } from "@miragon/bpmn-modeler-types";

import type { BpmnViewerHandle } from "../viewer/port/publicApi";
import type {
    BpmnSurface,
    EditingSurface,
    ModalSurface,
    ViewingSurface,
} from "../kernel/port/bpmnSurface";
import { createModeSession } from "../modeSession/service/modeSession";
import { isEditableSurface, isModelerSurface } from "../modeSession/service/surfaceCapabilities";
import type {
    ModeSession,
    ModeSessionOptions,
    ModelerSurfaceContext,
    SurfaceContext,
    SurfaceFactories,
} from "../modeSession/port/publicApi";
import {
    createSurfaceModeSession,
    type SurfaceModeFactories,
    type SurfaceModeSession,
    type SurfaceModeSessionOptions,
} from "./createSurfaceModeSession";

/**
 * The mode session over the handles each producer builds. The preset fakes carry
 * the members the preset handles carry; the kernel fakes copy `surfaceHandleOf`,
 * so a kernel viewer has `onCommandStackChanged` and `flushPendingInput` too, no
 * kernel surface has `flushContentSaved`, and only a modal one has `setMode`.
 */

type FakeKind = "viewer" | "editing" | "modal";

interface FakeOptions {
    id: string;
    kind: FakeKind;
    log: string[];
    /** The kernel shape: `base`, and the edit members on the viewer too. */
    kernel: boolean;
    initialMode?: "design" | "implement";
    pendingInput?: string;
}

interface Fake {
    readonly id: string;
    edit(): void;
}

function fakeSurface(options: FakeOptions): Fake {
    const { id, kind, log, kernel } = options;
    let pendingInput = options.pendingInput;
    let appliedInput = "";
    let mode = options.initialMode ?? "implement";
    const editListeners = new Set<() => void>();
    const exported = () => `<xml id="${id}"${appliedInput}/>`;
    const shared = {
        id,
        edit: () => editListeners.forEach((listener) => listener()),
        loadDiagram: vi.fn(async (xml: string) => {
            log.push(`${id}:load ${xml}`);
            return { warnings: [] };
        }),
        exportDiagram: vi.fn(async () => exported()),
        captureViewState: vi.fn(() => ({
            viewport: { x: 0, y: 0, width: 1, height: 1 },
            selectedElementIds: [id],
        })),
        applyViewState: vi.fn((state: { selectedElementIds: string[] }) => {
            log.push(`${id}:apply ${state.selectedElementIds.join(",")}`);
        }),
        setTheme: vi.fn(),
        setContrast: vi.fn(),
        destroy: vi.fn(() => log.push(`${id}:destroy`)),
    };
    const editMembers = {
        onCommandStackChanged: (listener: () => void) => {
            log.push(`${id}:subscribe`);
            editListeners.add(listener);
            return () => editListeners.delete(listener);
        },
        hasPendingInput: () => pendingInput !== undefined,
        flushPendingInput: () => {
            log.push(`${id}:flushPendingInput`);
            if (pendingInput !== undefined) {
                appliedInput = ` name="${pendingInput}"`;
                pendingInput = undefined;
            }
        },
    };
    const viewer = kernel ? { ...shared, ...editMembers, base: "viewer" } : shared;
    if (kind === "viewer") {
        return viewer;
    }
    const editing = {
        ...shared,
        ...editMembers,
        ...(kernel
            ? { base: "modeler" }
            : {
                  flushContentSaved: vi.fn(async () => {
                      log.push(`${id}:contentSaved`);
                  }),
              }),
        newDiagram: vi.fn(async () => ({ warnings: [] })),
    };
    if (kind === "editing") {
        return editing;
    }
    const modal = {
        ...editing,
        setMode: vi.fn((next: "design" | "implement") => {
            mode = next;
            log.push(`${id}:setMode ${next}`);
        }),
        getMode: vi.fn(() => mode),
    };
    return modal;
}

/** What every shape's session offers the matrix, whichever entry point built it. */
interface OpenedSession {
    readonly session: Pick<
        ModeSession,
        "getMode" | "availableModes" | "requestMode" | "flushPendingInput" | "onContentChanged"
    > & { getHandle(): unknown };
    /** Every fake the factories built, in order, with the context they got. */
    readonly built: { fake: Fake; mode?: string }[];
}

interface OpenOptions extends Omit<ModeSessionOptions, "surfaces" | "onSurfaceCreated"> {
    log: string[];
    viewPendingInput?: string;
}

interface Shape {
    readonly name: string;
    /** Whether the implement factory's surface toggles Design↔Implement live. */
    readonly toggles: boolean;
    /** Whether a rebuild delivers the outgoing surface's pending save. */
    readonly savesOnRebuild: boolean;
    open(options: OpenOptions): Promise<OpenedSession>;
}

function nextId(built: OpenedSession["built"], factory: string): string {
    return `${factory}#${built.filter(({ fake }) => fake.id.startsWith(factory)).length + 1}`;
}

const presetShape: Shape = {
    name: "preset handles",
    toggles: true,
    savesOnRebuild: true,
    async open({ log, viewPendingInput, ...options }) {
        const built: OpenedSession["built"] = [];
        const make = (factory: string, kind: FakeKind, ctxMode?: "design" | "implement") => {
            const fake = fakeSurface({
                id: nextId(built, factory),
                kind,
                log,
                kernel: false,
                initialMode: ctxMode,
                pendingInput: factory === "view" ? viewPendingInput : undefined,
            });
            built.push({ fake, mode: ctxMode });
            return fake;
        };
        const surfaces: SurfaceFactories = {
            view: async () => make("view", "viewer") as unknown as BpmnViewerHandle,
            design: async () => make("design", "editing") as never,
            implement: async (ctx: ModelerSurfaceContext) =>
                make("implement", "modal", ctx.mode) as never,
        };
        return { session: await createModeSession({ ...options, surfaces }), built };
    },
};

function kernelShape(name: string, implementKind: "editing" | "modal"): Shape {
    return {
        name,
        toggles: implementKind === "modal",
        savesOnRebuild: false,
        async open({ log, viewPendingInput, ...options }) {
            const built: OpenedSession["built"] = [];
            const make = (factory: string, kind: FakeKind, ctxMode?: "design" | "implement") => {
                const fake = fakeSurface({
                    id: nextId(built, factory),
                    kind,
                    log,
                    kernel: true,
                    initialMode: ctxMode,
                    pendingInput: factory === "view" ? viewPendingInput : undefined,
                });
                built.push({ fake, mode: ctxMode });
                return fake;
            };
            const surfaces: SurfaceModeFactories = {
                view: async () => make("view", "viewer") as unknown as ViewingSurface,
                design: async () => make("design", "editing") as unknown as EditingSurface,
                implement: async (ctx) =>
                    make("implement", implementKind, ctx.mode) as unknown as ModalSurface,
            };
            return { session: await createSurfaceModeSession({ ...options, surfaces }), built };
        },
    };
}

const SHAPES: readonly Shape[] = [
    presetShape,
    kernelShape("kernel modal surfaces", "modal"),
    kernelShape("kernel editing surfaces without a mode", "editing"),
];

const container = () => document.createElement("div");

describe.each(SHAPES)("the mode session over $name", (shape) => {
    it("offers every mode on a tagged model and opens Design on the implement factory", async () => {
        const log: string[] = [];
        const { session, built } = await shape.open({
            container: container(),
            engine: "c8",
            initialMode: "design",
            log,
        });

        expect(session.availableModes()).toEqual(["view", "design", "implement"]);
        expect(built.map(({ fake, mode }) => `${fake.id} ${mode}`)).toEqual(["implement#1 design"]);
    });

    it("offers View and Design on an untagged model, Design on the design factory", async () => {
        const log: string[] = [];
        const { session, built } = await shape.open({
            container: container(),
            engine: undefined,
            initialMode: "design",
            log,
        });

        expect(session.availableModes()).toEqual(["view", "design"]);
        expect(built.map(({ fake }) => fake.id)).toEqual(["design#1"]);
    });

    it("switches Design to Implement live when the surface holds a mode, else rebuilds it in the target mode", async () => {
        const log: string[] = [];
        const onModeChanged = vi.fn();
        const { session, built } = await shape.open({
            container: container(),
            engine: "c8",
            initialMode: "design",
            onModeChanged,
            log,
        });
        const designSurface = session.getHandle();

        await session.requestMode("implement");

        expect(session.getMode()).toBe("implement");
        if (shape.toggles) {
            expect(onModeChanged).toHaveBeenCalledExactlyOnceWith("implement", "toggle");
            expect(session.getHandle()).toBe(designSurface);
            expect(built).toHaveLength(1);
            expect(log).toEqual(["implement#1:subscribe", "implement#1:setMode implement"]);
        } else {
            expect(onModeChanged).toHaveBeenCalledExactlyOnceWith("implement", "recreate");
            expect(session.getHandle()).not.toBe(designSurface);
            expect(built.map(({ fake, mode }) => `${fake.id} ${mode}`)).toEqual([
                "implement#1 design",
                "implement#2 implement",
            ]);
            expect(log).toContain('implement#2:load <xml id="implement#1"/>');
        }
    });

    it("rebuilds View into Implement with the viewer's export and view state", async () => {
        const log: string[] = [];
        const onModeChanged = vi.fn();
        const { session } = await shape.open({
            container: container(),
            engine: "c8",
            initialMode: "view",
            onModeChanged,
            log,
        });

        await session.requestMode("implement");

        expect(onModeChanged).toHaveBeenCalledExactlyOnceWith("implement", "recreate");
        expect(log).toEqual([
            "view#1:destroy",
            "implement#1:subscribe",
            'implement#1:load <xml id="view#1"/>',
            "implement#1:apply view#1",
        ]);
    });

    it("forwards the editing surfaces' edits and none from the viewer", async () => {
        const log: string[] = [];
        const onContentChanged = vi.fn();
        const { session, built } = await shape.open({
            container: container(),
            engine: undefined,
            initialMode: "view",
            log,
        });
        session.onContentChanged(onContentChanged);

        built[0].fake.edit();
        expect(onContentChanged).not.toHaveBeenCalled();
        expect(log).not.toContain("view#1:subscribe");

        await session.requestMode("design");
        built[1].fake.edit();
        expect(onContentChanged).toHaveBeenCalledOnce();
    });

    it("never applies the viewer's pending input, on request or on a rebuild", async () => {
        const log: string[] = [];
        const { session } = await shape.open({
            container: container(),
            engine: undefined,
            initialMode: "view",
            viewPendingInput: "Typed",
            log,
        });

        session.flushPendingInput();
        await session.requestMode("design");

        expect(log).not.toContain("view#1:flushPendingInput");
        expect(log).toContain('design#1:load <xml id="view#1"/>');
    });

    it("applies the editing surface's pending input, then its pending save if it holds one, before beforeDestroy and the destroy", async () => {
        const log: string[] = [];
        const { session } = await shape.open({
            container: container(),
            engine: undefined,
            initialMode: "design",
            beforeDestroy: () => {
                log.push("beforeDestroy");
            },
            log,
        });

        await session.requestMode("view");

        expect(log).toEqual([
            "design#1:subscribe",
            "design#1:flushPendingInput",
            ...(shape.savesOnRebuild ? ["design#1:contentSaved"] : []),
            "beforeDestroy",
            "design#1:destroy",
            'view#1:load <xml id="design#1"/>',
            "view#1:apply design#1",
        ]);
    });

    it("still holds the outgoing surface in beforeDestroy, so a client saves its export there", async () => {
        const saved: string[] = [];
        const opened: OpenedSession = await shape.open({
            container: container(),
            engine: undefined,
            initialMode: "design",
            beforeDestroy: async () => {
                const outgoing = opened.session.getHandle() as {
                    exportDiagram(): Promise<string>;
                };
                saved.push(await outgoing.exportDiagram());
            },
            log: [],
        });

        await opened.session.requestMode("view");

        expect(saved).toEqual(['<xml id="design#1"/>']);
    });
});

describe("createSurfaceModeSession", () => {
    it("hands each kernel surface and its mode to onSurfaceCreated, and holds it as the live handle", async () => {
        const log: string[] = [];
        const created: [unknown, SurfaceMode][] = [];
        const viewer = fakeSurface({ id: "view", kind: "viewer", log, kernel: true });
        const modal = fakeSurface({ id: "implement", kind: "modal", log, kernel: true });
        const session = await createSurfaceModeSession({
            container: container(),
            engine: "c7",
            initialMode: "view",
            surfaces: {
                view: async () => viewer as unknown as ViewingSurface,
                implement: async () => modal as unknown as ModalSurface,
            },
            onSurfaceCreated: (surface, mode) => created.push([surface, mode]),
        });
        expect(session.getHandle()).toBe(viewer);

        await session.requestMode("implement");

        expect(session.getHandle()).toBe(modal);
        expect(created).toEqual([
            [viewer, "view"],
            [modal, "implement"],
        ]);
    });

    it("rejects without a factory for the engine, naming its own entry", async () => {
        const rejection = createSurfaceModeSession({
            container: container(),
            engine: undefined,
            surfaces: { implement: async () => ({}) as ModalSurface },
        });

        await expect(rejection).rejects.toThrow(
            "createSurfaceModeSession: no surface factory is available",
        );
        await expect(rejection).rejects.not.toThrow("createModeSession");
    });

    it("keeps createModeSession's rejection text", async () => {
        await expect(
            createModeSession({
                container: container(),
                engine: undefined,
                surfaces: { implement: async () => ({}) as never },
            }),
        ).rejects.toThrow(
            "createModeSession: no surface factory is available for this engine — " +
                "supply at least one of view / design / implement.",
        );
    });
});

describe("createSurfaceModeSession types", () => {
    it("takes a viewing surface for View and an editing or modal one for Design and Implement", () => {
        expectTypeOf<SurfaceModeFactories["view"]>().toEqualTypeOf<
            ((ctx: SurfaceContext) => Promise<ViewingSurface>) | undefined
        >();
        expectTypeOf<SurfaceModeFactories["design"]>().toEqualTypeOf<
            ((ctx: SurfaceContext) => Promise<EditingSurface | ModalSurface>) | undefined
        >();
        expectTypeOf<SurfaceModeFactories["implement"]>().toEqualTypeOf<
            ((ctx: ModelerSurfaceContext) => Promise<EditingSurface | ModalSurface>) | undefined
        >();
        expectTypeOf<ReturnType<SurfaceModeSession["getHandle"]>>().toEqualTypeOf<BpmnSurface>();
        expectTypeOf<
            Parameters<NonNullable<SurfaceModeSessionOptions["onSurfaceCreated"]>>
        >().toEqualTypeOf<[surface: BpmnSurface, mode: SurfaceMode]>();
    });

    it("rejects a preset viewer and an editing surface as View", () => {
        const presetViewer = async () => ({}) as BpmnViewerHandle;
        const editing = async () => ({}) as EditingSurface;
        const factories: SurfaceModeFactories[] = [
            // @ts-expect-error A preset handle is not a kernel surface.
            { view: presetViewer },
            // @ts-expect-error View is served by a surface on the viewer base.
            { view: editing },
        ];
        expect(factories).toHaveLength(2);
    });

    it("narrows the created surface through its base and setMode", () => {
        const onSurfaceCreated: SurfaceModeSessionOptions["onSurfaceCreated"] = (surface) => {
            if (surface.base === "viewer") {
                expectTypeOf(surface).toEqualTypeOf<ViewingSurface>();
            } else if ("setMode" in surface) {
                expectTypeOf(surface).toEqualTypeOf<ModalSurface>();
            } else {
                expectTypeOf(surface).toEqualTypeOf<EditingSurface>();
            }
        };
        expect(onSurfaceCreated).toBeTypeOf("function");
    });

    it("narrows a kernel surface to never through the preset guards, which suit preset handles only", () => {
        const surface = {} as BpmnSurface;
        if (isModelerSurface(surface)) {
            expectTypeOf(surface).toBeNever();
        }
        if (isEditableSurface(surface)) {
            expectTypeOf(surface).toBeNever();
        }
        expect(true).toBe(true);
    });
});

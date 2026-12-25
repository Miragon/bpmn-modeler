import Modeler from "bpmn-js/lib/Modeler";
import NavigatedViewer from "bpmn-js/lib/NavigatedViewer";
import NativeCopyPasteModule from "bpmn-js-native-copy-paste";
import { userEvent } from "vitest/browser";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Engine, NoModelerError } from "@miragon/bpmn-modeler-types";

import { clipboard } from "./clipboard/adapter/in/clipboardFeature";
import { createSurface } from "./composition/createSurface";
import type { BpmnSurface, EditingSurface } from "./kernel/port/bpmnSurface";

import { createModeler } from "./composition/createModeler";
import { kernelDefaultModules } from "./composition/kernelDefaults";
import type { BpmnModeler } from "./composition/presets/bpmnModeler";
import { modelerFeatures } from "./composition/presets/modelerFeatures";
import { KernelSurface } from "./kernel/service/kernelSurface";
import type { ContrastMode, ThemeMode } from "./kernel/domain/themeMode";
import { createDesigner } from "./composition/createDesigner";
import type { BpmnDesigner } from "./composition/presets/bpmnDesigner";
import { createViewer } from "./composition/createViewer";
import type { BpmnViewer } from "./composition/presets/bpmnViewer";
import { DiffViewer } from "./diff/service/DiffViewer";
import { FAR_FROM_ORIGIN_XML } from "./__fixtures__/bpmnXml";
import {
    mountCanvas,
    mountWithPanel,
    removeMounts,
    settleObserver,
    trackColorSchemeListeners,
    trackDocumentListeners,
    wait,
} from "./testing/surfaceMount";

/**
 * One lifecycle contract, run against every surface (modeler, designer, viewer,
 * kernel surfaces on both bases, diff pane). It only reproduces against a real bpmn-js instance and a real
 * ResizeObserver — jsdom stands up neither — so it lives in the browser project.
 * Exhaustive per-phase init-failure coverage stays in the jsdom
 * `surfaceLifecycle.spec.ts`; here each surface is exercised end to end.
 */

// A bpmn-js DI module whose service throws during construction, so the bpmn-js
// constructor inside each factory's init phase fails — the "allocation" failure.
const POISON_MODULE = {
    __init__: ["poison"],
    poison: [
        "type",
        class {
            constructor() {
                throw new Error("poison");
            }
        },
    ],
};

// Throws from bpmn-js's `attach`, which its constructor fires after every module initialised.
class ThrowsOnAttach {
    static $inject = ["eventBus"];
    constructor(eventBus: { on(event: string, listener: () => void): void }) {
        eventBus.on("attach", () => {
            throw new Error("attach poison");
        });
    }
}
const ATTACH_POISON_MODULE = {
    __init__: ["throwsOnAttach"],
    throwsOnAttach: ["type", ThrowsOnAttach],
};

const clipboardBridge = () => ({
    requestClipboard: vi.fn(async () => ""),
    writeClipboard: vi.fn(),
});

type Handle = { destroy(): void };

interface Mount {
    container: HTMLElement;
    panel?: HTMLElement;
    roots: HTMLElement[];
}

function mountWithPanelRoots(): Mount {
    const { container, panel } = mountWithPanel();
    return { container, panel, roots: [container, panel] };
}

interface SurfaceDescriptor {
    name: string;
    mount(): Mount;
    create(mount: Mount): Promise<Handle>;
    /** A create that fails during allocation/import, leaving the roots reusable. */
    createFailing(mount: Mount): Promise<Handle>;
    load(handle: Handle): Promise<void>;
    subscribeChannels(handle: Handle, onFire: () => void): Array<() => void>;
    /** Fires a user-driven viewbox change; absent when the surface exposes no canvas. */
    triggerViewbox?(handle: Handle): void;
    /** The diagram-js canvas; absent when the surface exposes none. */
    canvas?(handle: Handle): { resized(): void };
    /** Live-only accessors, each of which must throw once destroyed. */
    deadAccessors(handle: Handle): Array<() => unknown>;
    /** Switches the colour theme; absent when the surface has no theme setter. */
    setTheme?(handle: Handle, theme: ThemeMode): void;
    /** Switches the contrast; absent when the surface has no contrast setter. */
    setContrast?(handle: Handle, contrast: ContrastMode): void;
}

function assertClean(roots: HTMLElement[]): void {
    for (const root of roots) {
        expect(root.querySelector(".bjs-container")).toBeNull();
        expect(root.querySelector(".modeler-canvas-corner")).toBeNull();
        expect(root.querySelector(".fit-viewport-button")).toBeNull();
        expect(root.querySelector("[data-bpmn-theme]")).toBeNull();
        expect(root.querySelector("[data-bpmn-contrast]")).toBeNull();
        expect(root.querySelector("[data-bpmn-mode]")).toBeNull();
        // The container/panel roots carry the theme/mode attributes themselves.
        expect(root.hasAttribute("data-bpmn-theme")).toBe(false);
        expect(root.hasAttribute("data-bpmn-contrast")).toBe(false);
        expect(root.hasAttribute("data-bpmn-mode")).toBe(false);
    }
}

const surfaces: SurfaceDescriptor[] = [
    {
        name: "modeler",
        mount: mountWithPanelRoots,
        create: (m) =>
            createModeler(m.container, {
                engine: "c8",
                propertiesPanel: { parent: m.panel! },
            }),
        createFailing: (m) =>
            createModeler(m.container, {
                engine: "c8",
                propertiesPanel: { parent: m.panel! },
                additionalModules: [POISON_MODULE] as never,
            }),
        load: async (h) => {
            await (h as BpmnModeler).loadDiagram(FAR_FROM_ORIGIN_XML);
        },
        subscribeChannels: (h, onFire) => [
            (h as BpmnModeler).viewport.onViewportChanged(onFire),
            (h as BpmnModeler).onCommandStackChanged(onFire),
            (h as BpmnModeler).onFormatted(onFire),
        ],
        triggerViewbox: (h) => (h as BpmnModeler).getService("canvas").zoom(2),
        canvas: (h) => (h as BpmnModeler).getService("canvas"),
        deadAccessors: (h) => [
            () => (h as BpmnModeler).viewport,
            () => (h as BpmnModeler).selection,
            () => (h as BpmnModeler).rootElement,
        ],
        setTheme: (h, theme) => (h as BpmnModeler).setTheme(theme),
        setContrast: (h, contrast) => (h as BpmnModeler).setContrast(contrast),
    },
    {
        name: "designer",
        mount: mountWithPanelRoots,
        create: (m) => createDesigner(m.container, { propertiesPanel: { parent: m.panel! } }),
        createFailing: (m) =>
            createDesigner(m.container, {
                propertiesPanel: { parent: m.panel! },
                additionalModules: [POISON_MODULE] as never,
            }),
        load: async (h) => {
            await (h as BpmnDesigner).loadDiagram(FAR_FROM_ORIGIN_XML);
        },
        subscribeChannels: (h, onFire) => [
            (h as BpmnDesigner).viewport.onViewportChanged(onFire),
            (h as BpmnDesigner).onCommandStackChanged(onFire),
            (h as BpmnDesigner).onFormatted(onFire),
        ],
        triggerViewbox: (h) => (h as BpmnDesigner).getService("canvas").zoom(2),
        canvas: (h) => (h as BpmnDesigner).getService("canvas"),
        deadAccessors: (h) => [
            () => (h as BpmnDesigner).viewport,
            () => (h as BpmnDesigner).selection,
            () => (h as BpmnDesigner).rootElement,
        ],
        setTheme: (h, theme) => (h as BpmnDesigner).setTheme(theme),
        setContrast: (h, contrast) => (h as BpmnDesigner).setContrast(contrast),
    },
    {
        name: "viewer",
        mount: mountWithPanelRoots,
        create: (m) => createViewer(m.container, { propertiesPanel: { parent: m.panel! } }),
        createFailing: (m) =>
            createViewer(m.container, {
                propertiesPanel: { parent: m.panel! },
                additionalModules: [POISON_MODULE] as never,
            }),
        load: async (h) => {
            await (h as BpmnViewer).loadDiagram(FAR_FROM_ORIGIN_XML);
        },
        subscribeChannels: (h, onFire) => [(h as BpmnViewer).viewport.onViewportChanged(onFire)],
        triggerViewbox: (h) => (h as BpmnViewer).getService("canvas").zoom(2),
        canvas: (h) => (h as BpmnViewer).getService("canvas"),
        deadAccessors: (h) => [
            () => (h as BpmnViewer).viewport,
            () => (h as BpmnViewer).selection,
            () => (h as BpmnViewer).rootElement,
        ],
        setTheme: (h, theme) => (h as BpmnViewer).setTheme(theme),
        setContrast: (h, contrast) => (h as BpmnViewer).setContrast(contrast),
    },
    {
        name: "kernel surface on the modeler base",
        mount: mountWithPanelRoots,
        create: (m) =>
            createSurface(m.container, { base: Modeler, features: [], extraRoots: [m.panel!] }),
        createFailing: (m) =>
            createSurface(m.container, {
                base: Modeler,
                features: [{ id: "poison", modules: [POISON_MODULE] }],
                extraRoots: [m.panel!],
            }),
        load: async (h) => {
            await (h as BpmnSurface).loadDiagram(FAR_FROM_ORIGIN_XML);
        },
        subscribeChannels: (h, onFire) => [
            (h as BpmnSurface).viewport.onViewportChanged(onFire),
            (h as BpmnSurface).onCommandStackChanged(onFire),
        ],
        triggerViewbox: (h) => (h as EditingSurface).getService("canvas").zoom(2),
        canvas: (h) => (h as EditingSurface).getService("canvas"),
        deadAccessors: (h) => [
            () => (h as BpmnSurface).viewport,
            () => (h as BpmnSurface).selection,
            () => (h as BpmnSurface).rootElement,
        ],
        setTheme: (h, theme) => (h as BpmnSurface).setTheme(theme),
        setContrast: (h, contrast) => (h as BpmnSurface).setContrast(contrast),
    },
    {
        name: "kernel surface on the viewer base",
        mount: mountWithPanelRoots,
        create: (m) =>
            createSurface(m.container, {
                base: NavigatedViewer,
                features: [],
                extraRoots: [m.panel!],
            }),
        createFailing: (m) =>
            createSurface(m.container, {
                base: NavigatedViewer,
                features: [{ id: "poison", modules: [POISON_MODULE] }],
                extraRoots: [m.panel!],
            }),
        load: async (h) => {
            await (h as BpmnSurface).loadDiagram(FAR_FROM_ORIGIN_XML);
        },
        subscribeChannels: (h, onFire) => [(h as BpmnSurface).viewport.onViewportChanged(onFire)],
        triggerViewbox: (h) =>
            (h as BpmnSurface).getService<{ zoom(n: number): void }>("canvas").zoom(2),
        canvas: (h) => (h as BpmnSurface).getService<{ resized(): void }>("canvas"),
        deadAccessors: (h) => [
            () => (h as BpmnSurface).viewport,
            () => (h as BpmnSurface).selection,
            () => (h as BpmnSurface).rootElement,
        ],
        setTheme: (h, theme) => (h as BpmnSurface).setTheme(theme),
        setContrast: (h, contrast) => (h as BpmnSurface).setContrast(contrast),
    },
    {
        name: "diffViewer",
        mount: () => {
            const container = mountCanvas();
            return { container, roots: [container] };
        },
        create: async (m) => {
            const diff = new DiffViewer(m.container);
            await diff.importXML(FAR_FROM_ORIGIN_XML);
            return diff;
        },
        // Allocation cannot fail (the constructor takes no options); a malformed
        // import is the diff pane's only load-time failure.
        createFailing: async (m) => {
            const diff = new DiffViewer(m.container);
            try {
                await diff.importXML("<not-bpmn/>");
            } catch (error) {
                diff.destroy();
                throw error;
            }
            return diff;
        },
        load: () => Promise.resolve(),
        subscribeChannels: (h, onFire) => [(h as DiffViewer).onViewportChanged(onFire)],
        deadAccessors: (h) => [() => (h as DiffViewer).getViewport()],
    },
];

afterEach(removeMounts);

describe.each(surfaces)("$name lifecycle contract", (surface) => {
    it("destroys cleanly: no DOM residue, balanced listeners, dead accessors", async () => {
        const tracker = trackDocumentListeners("keydown");
        const mount = surface.mount();
        const handle = await surface.create(mount);
        await surface.load(handle);
        const disposers = surface.subscribeChannels(handle, vi.fn());
        surface.triggerViewbox?.(handle);
        await settleObserver();

        handle.destroy();

        assertClean(mount.roots);

        const { added, removed } = tracker.counts();
        expect(removed).toBe(added);
        tracker.restore();

        for (const readAccessor of surface.deadAccessors(handle)) {
            expect(readAccessor).toThrow(NoModelerError);
        }

        // Idempotent: a second destroy neither throws nor re-runs disposers.
        expect(() => handle.destroy()).not.toThrow();

        // Channel disposers stay callable after teardown.
        for (const dispose of disposers) {
            expect(() => dispose()).not.toThrow();
        }
    });

    it("fires no channel callback after destroy", async () => {
        if (!surface.triggerViewbox) {
            return;
        }
        const onFire = vi.fn();
        const mount = surface.mount();
        const handle = await surface.create(mount);
        await surface.load(handle);
        surface.subscribeChannels(handle, onFire);
        await settleObserver();
        onFire.mockClear();

        // Pan just before destroy: the self-hooked debounce must be cancelled.
        surface.triggerViewbox(handle);
        handle.destroy();
        await wait(250);

        expect(onFire).not.toHaveBeenCalled();
    });

    it("stops observing the container size once destroyed", async () => {
        if (!surface.canvas) {
            return;
        }
        const mount = surface.mount();
        const handle = await surface.create(mount);
        await surface.load(handle);
        await settleObserver();
        const resized = vi.spyOn(surface.canvas(handle), "resized");

        handle.destroy();
        mount.container.style.width = "400px";
        await settleObserver();

        expect(resized).not.toHaveBeenCalled();
    });

    it("ignores setTheme once destroyed: no theme attribute, no scheme listener", async () => {
        if (!surface.setTheme) {
            return;
        }
        const schemeListeners = trackColorSchemeListeners();
        try {
            const mount = surface.mount();
            const handle = await surface.create(mount);
            handle.destroy();

            surface.setTheme(handle, "dark");
            surface.setTheme(handle, "automatic");

            assertClean(mount.roots);
            const { added, removed } = schemeListeners.counts();
            expect(removed).toBe(added);
        } finally {
            schemeListeners.restore();
        }
    });

    it("sets high contrast on every root and clears it on destroy", async () => {
        if (!surface.setContrast) {
            return;
        }
        const mount = surface.mount();
        const handle = await surface.create(mount);

        surface.setContrast(handle, "high");
        const marked = mount.roots.map((root) => root.getAttribute("data-bpmn-contrast"));
        handle.destroy();

        expect(marked).toEqual(mount.roots.map(() => "high"));
        assertClean(mount.roots);
    });

    it("ignores setContrast once destroyed", async () => {
        if (!surface.setContrast) {
            return;
        }
        const mount = surface.mount();
        const handle = await surface.create(mount);
        handle.destroy();

        surface.setContrast(handle, "high");

        assertClean(mount.roots);
    });

    it("rejects a failed create, leaves zero residue, and stays reusable", async () => {
        const mount = surface.mount();

        await expect(surface.createFailing(mount)).rejects.toThrow();
        assertClean(mount.roots);

        const handle = await surface.create(mount);
        await surface.load(handle);
        expect(() => handle.destroy()).not.toThrow();
        assertClean(mount.roots);
    });
});

interface AttachFailure {
    name: string;
    createFailing(mount: Mount): Promise<unknown>;
}

const ATTACH_FAILURES: AttachFailure[] = [
    {
        name: "modeler",
        createFailing: (m) =>
            createModeler(m.container, {
                engine: "c8",
                propertiesPanel: { parent: m.panel! },
                clipboard: { bridge: clipboardBridge() },
                additionalModules: [ATTACH_POISON_MODULE],
            }),
    },
    {
        name: "designer",
        createFailing: (m) =>
            createDesigner(m.container, {
                propertiesPanel: { parent: m.panel! },
                clipboard: { bridge: clipboardBridge() },
                additionalModules: [ATTACH_POISON_MODULE],
            }),
    },
    {
        name: "kernel surface",
        createFailing: (m) =>
            createSurface(m.container, {
                base: Modeler,
                features: [
                    { id: "nativeCopyPaste", modules: [NativeCopyPasteModule] },
                    clipboard({ bridge: clipboardBridge() }),
                    { id: "poison", modules: [ATTACH_POISON_MODULE] },
                ],
                extraRoots: [m.panel!],
            }),
    },
];

describe.each(ATTACH_FAILURES)("$name construction failing on attach", (surface) => {
    it("leaves the page as it found it: no listener, no execCommand patch, clean roots", async () => {
        const tracker = trackDocumentListeners("keydown");
        try {
            const mount = mountWithPanelRoots();

            await expect(surface.createFailing(mount)).rejects.toThrow("attach poison");

            assertClean(mount.roots);
            expect(Object.hasOwn(document, "execCommand")).toBe(false);
            const { added, removed } = tracker.counts();
            expect(removed).toBe(added);
        } finally {
            tracker.restore();
        }
    });
});

describe.each([
    {
        name: "modeler",
        create: (m: Mount) =>
            createModeler(m.container, { engine: "c8", propertiesPanel: { parent: m.panel! } }),
    },
    {
        name: "designer",
        create: (m: Mount) =>
            createDesigner(m.container, { propertiesPanel: { parent: m.panel! } }),
    },
    { name: "viewer", create: (m: Mount) => createViewer(m.container, {}) },
    {
        name: "kernel surface",
        create: (m: Mount) => createSurface(m.container, { base: Modeler, features: [] }),
    },
])("$name canvas corners", ({ create }) => {
    // Their place sets the tab order: palette, bottom left, bottom right. The minimap's map, which the
    // library builds first, has no control left to reach once its toggle moves into the island.
    it("end the canvas, the view island with fit last", async () => {
        const mount = mountWithPanelRoots();
        const handle = await create(mount);
        try {
            const canvas = mount.container.querySelector(".djs-container")!;
            const chrome = [
                ".djs-minimap",
                ".djs-palette",
                '.modeler-canvas-corner[data-corner="bottom-left"]',
                '.modeler-canvas-corner[data-corner="bottom-right"]',
            ].flatMap((selector) => [...canvas.querySelectorAll(`:scope > ${selector}`)]);
            const inPageOrder = [...canvas.children].filter((child) => chrome.includes(child));

            expect(inPageOrder).toEqual(chrome);
            expect(canvas.lastElementChild?.getAttribute("data-corner")).toBe("bottom-right");
            expect(canvas.lastElementChild?.querySelector(".fit-viewport-button")).not.toBeNull();
        } finally {
            handle.destroy();
        }
    });

    it("take Tab from the canvas through the palette, the bottom left, then the view island to fit", async () => {
        const mount = mountWithPanelRoots();
        const handle = await create(mount);
        try {
            const canvas = mount.container.querySelector(".djs-container")!;
            const rank = (element: Element) =>
                [".djs-palette", '[data-corner="bottom-left"]', '[data-corner="bottom-right"]']
                    .map((selector) => element.closest(selector))
                    .findIndex(Boolean);
            // The canvas keeps Tab for itself, so the walk starts right after it.
            const start = document.createElement("button");
            canvas.querySelector(":scope > svg")!.after(start);
            start.focus();
            const reached: Element[] = [];
            for (let step = 0; step < 40; step++) {
                await userEvent.tab();
                if (!canvas.contains(document.activeElement)) break;
                reached.push(document.activeElement!);
            }

            start.remove();
            const ranks = reached.map(rank);
            expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
            expect(reached.at(-1)?.classList).toContain("fit-viewport-button");
        } finally {
            handle.destroy();
        }
    });
});

describe.each([
    {
        name: "modeler",
        createFailing: (m: Mount) =>
            createModeler(m.container, {
                engine: "c8",
                propertiesPanel: { parent: m.panel! },
                additionalModules: [POISON_MODULE] as never,
            }),
    },
    {
        name: "kernel surface",
        createFailing: (m: Mount) =>
            createSurface(m.container, {
                base: Modeler,
                features: [{ id: "poison", modules: [POISON_MODULE] }],
            }),
    },
])("$name construction failing in a module's __init__", ({ createFailing }) => {
    // The teardown fires diagram.destroy on a canvas that never initialised.
    it("rejects with the module's error and logs no secondary teardown error", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        try {
            const mount = mountWithPanelRoots();

            await expect(createFailing(mount)).rejects.toThrow("poison");

            assertClean(mount.roots);
            expect(consoleError).not.toHaveBeenCalled();
        } finally {
            consoleError.mockRestore();
        }
    });
});

describe("BpmnModeler construction failing after diagram.init", () => {
    it("leaves no mode attribute on its roots", async () => {
        class ThrowsOnDiagramInit {
            static $inject = ["eventBus"];
            constructor(eventBus: { on(event: string, listener: () => void): void }) {
                eventBus.on("diagram.init", () => {
                    throw new Error("late poison");
                });
            }
        }
        const mount = mountWithPanelRoots();

        await expect(
            createModeler(mount.container, {
                engine: "c8",
                propertiesPanel: { parent: mount.panel! },
                additionalModules: [
                    {
                        __init__: ["throwsOnDiagramInit"],
                        throwsOnDiagramInit: ["type", ThrowsOnDiagramInit],
                    },
                ],
            }),
        ).rejects.toThrow("late poison");

        assertClean(mount.roots);
    });
});

function modelerKernel(mount: Mount, engine: Engine) {
    const options = { engine, propertiesPanel: { parent: mount.panel! } };
    return new KernelSurface(
        mount.container,
        {
            base: Modeler,
            features: modelerFeatures(mount.container, options),
            mode: "design",
            extraRoots: [mount.panel!],
        },
        kernelDefaultModules(),
    );
}

describe("the modeler's kernel surface while its engine chunks load", () => {
    it("allocates nothing when destroyed during the load", async () => {
        const mount = mountWithPanelRoots();
        const kernel = modelerKernel(mount, "c7");

        const initialized = kernel.init();
        kernel.destroy();
        await initialized;

        assertClean(mount.roots);
        expect(() => kernel.getService("canvas")).toThrow(NoModelerError);
    });
});

describe("the modeler's kernel surface initialised again", () => {
    it("keeps setTheme working after init() disposes the previous store", async () => {
        const mount = mountWithPanelRoots();
        const kernel = modelerKernel(mount, "c8");
        await kernel.init();
        kernel.setTheme("dark");

        await kernel.init();
        kernel.setTheme("dark");

        for (const root of mount.roots) {
            expect(root.getAttribute("data-bpmn-theme")).toBe("dark");
        }
        kernel.destroy();
        assertClean(mount.roots);
    });

    it("keeps setContrast working after init() disposes the previous store", async () => {
        const mount = mountWithPanelRoots();
        const kernel = modelerKernel(mount, "c8");
        await kernel.init();
        kernel.setContrast("high");

        await kernel.init();
        kernel.setContrast("high");

        for (const root of mount.roots) {
            expect(root.getAttribute("data-bpmn-contrast")).toBe("high");
        }
        kernel.destroy();
        assertClean(mount.roots);
    });

    it("marks the roots with the new instance's mode and follows its changes", async () => {
        const mount = mountWithPanelRoots();
        const modeler = modelerKernel(mount, "c8");
        await modeler.init();
        modeler.setMode("implement");

        await modeler.init();
        const afterReinit = mount.roots.map((root) => root.getAttribute("data-bpmn-mode"));
        modeler.setMode("implement");
        const afterChange = mount.roots.map((root) => root.getAttribute("data-bpmn-mode"));

        expect(afterReinit).toEqual(["design", "design"]);
        expect(afterChange).toEqual(["implement", "implement"]);
        modeler.destroy();
        assertClean(mount.roots);
    });
});

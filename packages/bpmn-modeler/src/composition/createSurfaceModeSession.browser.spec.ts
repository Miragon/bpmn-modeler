import type { Element } from "bpmn-js/lib/model/Types";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FAR_FROM_ORIGIN_XML, tagAsCamunda8 } from "../__fixtures__/bpmnXml";
import { COLLAPSED_SUBPROCESS_BEFORE_XML } from "../diff/__fixtures__/collapsedSubprocessDiff";
import { camunda8 } from "../engines/adapter/in/camunda8Feature";
import type { ViewportData } from "../kernel/domain/viewState";
import type { BpmnSurface, EditingSurface, ModalSurface } from "../kernel/port/bpmnSurface";
import { propertiesPanel } from "../propertiesPanel/adapter/in/propertiesPanelFeature";
import {
    afterPaint,
    mountWithPanel,
    removeMounts,
    settleObserver,
    type SurfaceMount,
} from "../testing/surfaceMount";
import { createSurface } from "./createSurface";
import {
    createSurfaceModeSession,
    type SurfaceModeFactories,
    type SurfaceModeSession,
    type SurfaceModeSessionOptions,
} from "./createSurfaceModeSession";
import { modelerBase, viewerBase } from "./surfaceBases";

/**
 * The mode session over real kernel surfaces: a viewer on `viewerBase`, and on
 * `modelerBase` an `implement` surface with Camunda 8 and the properties panel,
 * modal (built with `mode: ctx.mode`) or not.
 */

const IMPLEMENT_ONLY_GROUP = '[data-group-id="group-Zeebe__ExecutionListeners"]';
const DRILLED_IN_VIEWPORT = { x: 1700, y: 1900, width: 1200, height: 900 };

interface FactoryOptions {
    modal?: boolean;
    /** On a surface built without a mode, hand `ctx.mode` to the panel. */
    panelMode?: boolean;
    onKernelModeChanged?: (mode: string) => void;
}

function kernelSurfaces(mount: SurfaceMount, factory: FactoryOptions = {}): SurfaceModeFactories {
    const { modal = true, panelMode = false, onKernelModeChanged } = factory;
    const panelRoots = { extraRoots: [mount.panel] };
    return {
        view: ({ container, theme }) =>
            createSurface(container, { base: viewerBase, features: [], theme }),
        design: ({ container, theme }) =>
            createSurface(container, { base: modelerBase, features: [], theme }),
        implement: async ({ container, theme, mode }) => {
            const panel = propertiesPanel({
                parent: mount.panel,
                mode: panelMode ? mode : undefined,
            });
            const features = [await camunda8(), panel];
            return modal
                ? createSurface(container, {
                      base: modelerBase,
                      features,
                      theme,
                      ...panelRoots,
                      mode,
                      onModeChanged: onKernelModeChanged,
                  })
                : createSurface(container, { base: modelerBase, features, theme, ...panelRoots });
        },
    };
}

let session: SurfaceModeSession | undefined;

afterEach(async () => {
    await session?.destroy();
    session = undefined;
    removeMounts();
});

async function open(
    mount: SurfaceMount,
    options: Omit<SurfaceModeSessionOptions, "container" | "surfaces">,
    factory?: FactoryOptions,
): Promise<SurfaceModeSession> {
    session = await createSurfaceModeSession({
        ...options,
        container: mount.container,
        surfaces: kernelSurfaces(mount, factory),
    });
    return session;
}

function editingSurfaceOf(opened: SurfaceModeSession): EditingSurface {
    const surface = opened.getHandle();
    if (surface.base !== "modeler") {
        throw new Error(`the ${opened.getMode()} surface does not edit`);
    }
    return surface;
}

function renameTask(surface: EditingSurface, name: string): void {
    const task = surface.getService("elementRegistry").get("Task_1") as Element;
    surface.getService("modeling").updateLabel(task, name);
}

async function typeNameInPanel(mount: SurfaceMount, surface: BpmnSurface, name: string) {
    surface.selection.selectElementsByIds(["Task_1"]);
    const nameField = () =>
        mount.panel.querySelector<HTMLTextAreaElement>("#bio-properties-panel-name");
    await expect.poll(() => nameField()?.value).toBe("A");
    nameField()!.value = name;
    nameField()!.dispatchEvent(new Event("input", { bubbles: true }));
    await afterPaint();
}

describe("createSurfaceModeSession over real kernel surfaces", () => {
    it("carries a tagged model's plane, viewport and selection from View into Implement", async () => {
        const mount = mountWithPanel();
        const onModeChanged = vi.fn();
        const opened = await open(mount, { engine: "c8", initialMode: "view", onModeChanged });
        const viewer = opened.getHandle();
        expect(viewer.base).toBe("viewer");
        await viewer.loadDiagram(tagAsCamunda8(COLLAPSED_SUBPROCESS_BEFORE_XML));
        viewer.rootElement.setRootElementById("Main_Subprocess_plane");
        viewer.viewport.setViewport(DRILLED_IN_VIEWPORT);
        viewer.selection.selectElementsByIds(["Inner_Task"]);
        await settleObserver();
        const before: ViewportData = viewer.viewport.getViewport();

        await opened.requestMode("implement");
        await settleObserver();

        const implement = opened.getHandle();
        expect(onModeChanged).toHaveBeenCalledExactlyOnceWith("implement", "recreate");
        expect(implement.base === "modeler" && "setMode" in implement).toBe(true);
        expect(mount.container.dataset.bpmnMode).toBe("implement");
        expect(implement.rootElement.getRootElementId()).toBe("Main_Subprocess_plane");
        expect(implement.selection.getSelectedElementIds()).toEqual(["Inner_Task"]);
        const after = implement.viewport.getViewport();
        expect(after.x).toBeCloseTo(before.x, 0);
        expect(after.y).toBeCloseTo(before.y, 0);
        expect(after.width).toBeCloseTo(before.width, 0);
        expect(after.height).toBeCloseTo(before.height, 0);
    });

    it("toggles a modal surface between Design and Implement, keeping the handle and undo, and the panel and mode attribute follow", async () => {
        const mount = mountWithPanel();
        const order: string[] = [];
        const opened = await open(
            mount,
            {
                engine: "c8",
                initialMode: "design",
                onModeChanged: (mode, transition) => order.push(`session ${mode} ${transition}`),
            },
            { onKernelModeChanged: (mode) => order.push(`surface ${mode}`) },
        );
        const designSurface = editingSurfaceOf(opened);
        await designSurface.loadDiagram(tagAsCamunda8(FAR_FROM_ORIGIN_XML));
        renameTask(designSurface, "Renamed in Design");
        designSurface.selection.selectElementsByIds(["Task_1"]);
        await afterPaint();
        expect(mount.panel.querySelector(IMPLEMENT_ONLY_GROUP)).toBeNull();

        await opened.requestMode("implement");
        await afterPaint();

        expect(opened.getHandle()).toBe(designSurface);
        expect(order).toEqual(["surface implement", "session implement toggle"]);
        expect(mount.container.dataset.bpmnMode).toBe("implement");
        expect(mount.panel.dataset.bpmnMode).toBe("implement");
        await expect.poll(() => mount.panel.querySelector(IMPLEMENT_ONLY_GROUP)).not.toBeNull();
        expect(designSurface.getService("commandStack").canUndo()).toBe(true);

        await opened.requestMode("design");
        await afterPaint();

        expect((opened.getHandle() as ModalSurface).getMode()).toBe("design");
        expect(mount.panel.querySelector(IMPLEMENT_ONLY_GROUP)).toBeNull();
    });

    it("rebuilds an implement surface built without a mode for Design↔Implement", async () => {
        const mount = mountWithPanel();
        const onModeChanged = vi.fn();
        const opened = await open(
            mount,
            { engine: "c8", initialMode: "design", onModeChanged },
            { modal: false },
        );
        const designSurface = editingSurfaceOf(opened);
        expect("setMode" in designSurface).toBe(false);
        await designSurface.loadDiagram(tagAsCamunda8(FAR_FROM_ORIGIN_XML));
        renameTask(designSurface, "Renamed in Design");
        await afterPaint();

        await opened.requestMode("implement");

        expect(onModeChanged).toHaveBeenCalledExactlyOnceWith("implement", "recreate");
        // `not.toBe` would deep-compare the destroyed surface, whose manager getters throw.
        expect(opened.getHandle() === designSurface).toBe(false);
        await expect(opened.getHandle().exportDiagram()).resolves.toContain(
            'name="Renamed in Design"',
        );
    });

    it("shows Implement entries on a rebuilt surface whose panel gets ctx.mode", async () => {
        const mount = mountWithPanel();
        const opened = await open(
            mount,
            { engine: "c8", initialMode: "design" },
            { modal: false, panelMode: true },
        );
        await opened.getHandle().loadDiagram(tagAsCamunda8(FAR_FROM_ORIGIN_XML));

        await opened.requestMode("implement");
        opened.getHandle().selection.selectElementsByIds(["Task_1"]);
        await afterPaint();

        expect("setMode" in opened.getHandle()).toBe(false);
        await expect.poll(() => mount.panel.querySelector(IMPLEMENT_ONLY_GROUP)).not.toBeNull();
    });

    it("applies a value the panel still debounces and forwards edits through Design → Implement → View and back", async () => {
        const mount = mountWithPanel();
        const onError = vi.fn();
        const onContentChanged = vi.fn();
        const opened = await open(mount, { engine: "c8", initialMode: "design", onError });
        opened.onContentChanged(onContentChanged);
        const modal = editingSurfaceOf(opened);
        await modal.loadDiagram(tagAsCamunda8(FAR_FROM_ORIGIN_XML));
        await afterPaint();

        await opened.requestMode("implement");
        await typeNameInPanel(mount, modal, "Typed in the panel");
        expect(onContentChanged).not.toHaveBeenCalled();

        await opened.requestMode("view");
        await afterPaint();

        expect(onError).not.toHaveBeenCalled();
        expect(onContentChanged).toHaveBeenCalledOnce();
        expect(opened.getHandle().base).toBe("viewer");
        await expect(opened.getHandle().exportDiagram()).resolves.toContain(
            'name="Typed in the panel"',
        );

        await opened.requestMode("design");
        await afterPaint();
        onContentChanged.mockClear();
        renameTask(editingSurfaceOf(opened), "Renamed after the round trip");

        expect(onError).not.toHaveBeenCalled();
        expect(onContentChanged).toHaveBeenCalledOnce();
        await expect(opened.getHandle().exportDiagram()).resolves.toContain(
            'name="Renamed after the round trip"',
        );
    });

    it("saves in beforeDestroy only when the outgoing surface has unsaved edits", async () => {
        const mount = mountWithPanel();
        const saved: string[] = [];
        let unsaved = false;
        const opened: SurfaceModeSession = await open(mount, {
            engine: "c8",
            initialMode: "view",
            beforeDestroy: async () => {
                if (!unsaved) return;
                saved.push(await opened.getHandle().exportDiagram());
                unsaved = false;
            },
            // Fires after a rebuild's import; onSurfaceCreated fires before it.
            onModeChanged: (_mode, transition) => {
                if (transition !== "toggle") unsaved = false;
            },
        });
        opened.onContentChanged(() => {
            unsaved = true;
        });
        await opened.getHandle().loadDiagram(tagAsCamunda8(FAR_FROM_ORIGIN_XML));

        await opened.requestMode("implement");
        renameTask(editingSurfaceOf(opened), "Renamed in Implement");
        await opened.requestMode("view");
        await opened.requestMode("implement");
        await opened.requestMode("view");

        expect(saved).toHaveLength(1);
        expect(saved[0]).toContain('name="Renamed in Implement"');
    });

    it("hands an untagged model between Design and View and offers no Implement", async () => {
        const mount = mountWithPanel();
        const opened = await open(mount, { engine: undefined, initialMode: "design" });
        expect(opened.availableModes()).toEqual(["view", "design"]);
        const designSurface = editingSurfaceOf(opened);
        await designSurface.loadDiagram(FAR_FROM_ORIGIN_XML);
        renameTask(designSurface, "Renamed in Design");
        await afterPaint();

        await opened.requestMode("implement");
        expect(opened.getHandle()).toBe(designSurface);

        await opened.requestMode("view");
        expect(opened.getHandle().base).toBe("viewer");
        await opened.requestMode("design");

        expect(opened.getMode()).toBe("design");
        await expect(opened.getHandle().exportDiagram()).resolves.toContain(
            'name="Renamed in Design"',
        );
    });

    it("leaves one canvas and one panel after View → Implement → View → Implement", async () => {
        const mount = mountWithPanel();
        const opened = await open(mount, { engine: "c8", initialMode: "view" });
        await opened.getHandle().loadDiagram(tagAsCamunda8(FAR_FROM_ORIGIN_XML));

        for (const mode of ["implement", "view", "implement"] as const) {
            await opened.requestMode(mode);
            await afterPaint();
        }
        opened.getHandle().selection.selectElementsByIds(["Task_1"]);
        await afterPaint();

        expect(opened.getMode()).toBe("implement");
        expect(mount.container.querySelectorAll(".djs-container")).toHaveLength(1);
        await expect
            .poll(() => mount.panel.querySelectorAll(".bio-properties-panel").length)
            .toBe(1);
    });
});

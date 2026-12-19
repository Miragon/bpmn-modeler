import { afterEach, describe, expect, it, vi } from "vitest";

import type { CoreServiceAccessor } from "../port/coreServices";
import { SurfaceView } from "./viewState";

vi.mock("./initialViewport", async (importOriginal) => ({
    ...(await importOriginal<typeof import("./initialViewport")>()),
    armInitialViewportPolicy: () => () => undefined,
}));

function fakeEventBus() {
    const listeners = new Map<string, Set<() => void>>();
    return {
        on: (event: string, _priority: number, listener: () => void) => {
            const forEvent = listeners.get(event) ?? new Set();
            forEvent.add(listener);
            listeners.set(event, forEvent);
        },
        off: (event: string, listener: () => void) => listeners.get(event)?.delete(listener),
        fire: (event: string) => listeners.get(event)?.forEach((listener) => listener()),
        listening: (event: string) => listeners.get(event)?.size ?? 0,
    };
}

function surfaceView() {
    const eventBus = fakeEventBus();
    const view = new SurfaceView(((name: string) => {
        // The initial fit is mocked out; it only needs a canvas to hand over.
        if (name === "canvas") return {};
        if (name === "eventBus") return eventBus;
        throw new Error("services are faked per manager");
    }) as unknown as CoreServiceAccessor);
    const getViewport = vi
        .spyOn(view.viewport, "getViewport")
        .mockReturnValue({ x: 10, y: 20, width: 800, height: 600 });
    const setViewport = vi.spyOn(view.viewport, "setViewport").mockReturnValue(true);
    const fitViewport = vi.spyOn(view.viewport, "fitViewport").mockReturnValue(true);
    const getRootElementId = vi
        .spyOn(view.rootElement, "getRootElementId")
        .mockReturnValue("SubProcess_1_plane");
    const setRootElementById = vi
        .spyOn(view.rootElement, "setRootElementById")
        .mockReturnValue(true);
    vi.spyOn(view.selection, "getSelectedElementIds").mockReturnValue(["Task_1", "Task_2"]);
    const selectElementsByIds = vi
        .spyOn(view.selection, "selectElementsByIds")
        .mockImplementation(() => {});
    return {
        view,
        eventBus,
        getViewport,
        setViewport,
        fitViewport,
        getRootElementId,
        setRootElementById,
        selectElementsByIds,
    };
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe("SurfaceView", () => {
    it("captures the plane, viewbox, and selection into a single snapshot", () => {
        const { view } = surfaceView();

        expect(view.capture()).toEqual({
            rootElementId: "SubProcess_1_plane",
            viewport: { x: 10, y: 20, width: 800, height: 600 },
            selectedElementIds: ["Task_1", "Task_2"],
        });
    });

    it("captures an undefined rootElementId on the top-level (implicit) plane", () => {
        const { view, getRootElementId } = surfaceView();
        getRootElementId.mockReturnValue(undefined);

        expect(view.capture().rootElementId).toBeUndefined();
    });

    it("applies root before viewport before selection", () => {
        const { view, setRootElementById, setViewport, selectElementsByIds } = surfaceView();

        view.apply({
            rootElementId: "SubProcess_1_plane",
            viewport: { x: 0, y: 0, width: 1000, height: 800 },
            selectedElementIds: ["Task_1"],
        });

        expect(setRootElementById).toHaveBeenCalledWith("SubProcess_1_plane");
        expect(setViewport).toHaveBeenCalledWith({ x: 0, y: 0, width: 1000, height: 800 });
        expect(selectElementsByIds).toHaveBeenCalledWith(["Task_1"]);
        // Viewbox coordinates are plane-relative, and the drill-down fit on
        // `root.set` must be overwritten by the restored viewbox.
        const rootOrder = setRootElementById.mock.invocationCallOrder[0]!;
        const viewportOrder = setViewport.mock.invocationCallOrder[0]!;
        const selectionOrder = selectElementsByIds.mock.invocationCallOrder[0]!;
        expect(rootOrder).toBeLessThan(viewportOrder);
        expect(viewportOrder).toBeLessThan(selectionOrder);
    });

    it("fits the plane shown instead of putting a viewbox onto a plane it was not taken on", () => {
        const { view, getRootElementId, setViewport, fitViewport, selectElementsByIds } =
            surfaceView();
        getRootElementId.mockReturnValue("Process_1");

        view.apply({
            rootElementId: "SubProcess_1_plane",
            viewport: { x: 1700, y: 1900, width: 800, height: 600 },
            selectedElementIds: ["Task_1"],
        });

        expect(setViewport).not.toHaveBeenCalled();
        expect(fitViewport).toHaveBeenCalledOnce();
        expect(selectElementsByIds).toHaveBeenCalledWith(["Task_1"]);
    });

    it("passes an undefined rootElementId through (top-level plane, no switch)", () => {
        const { view, getRootElementId, setRootElementById } = surfaceView();
        getRootElementId.mockReturnValue(undefined);

        view.apply(view.capture());

        expect(setRootElementById).toHaveBeenCalledWith(undefined);
    });
});

describe("SurfaceView across a re-import", () => {
    it("puts the plane, viewbox and selection back after the re-import", async () => {
        const { view, setRootElementById, setViewport, selectElementsByIds } = surfaceView();
        view.diagramLoaded();
        const reimport = vi.fn(async () => "imported");

        await expect(view.keepAcross(reimport)).resolves.toBe("imported");

        expect(setRootElementById).toHaveBeenCalledWith("SubProcess_1_plane");
        expect(setViewport).toHaveBeenCalledWith({ x: 10, y: 20, width: 800, height: 600 });
        expect(selectElementsByIds).toHaveBeenCalledWith(["Task_1", "Task_2"]);
        expect(reimport.mock.invocationCallOrder[0]!).toBeLessThan(
            setViewport.mock.invocationCallOrder[0]!,
        );
    });

    it("leaves the first import to the initial fit, since nothing was shown before it", async () => {
        const { view, getViewport, setViewport } = surfaceView();

        await view.keepAcross(async () => undefined);

        expect(getViewport).not.toHaveBeenCalled();
        expect(setViewport).not.toHaveBeenCalled();
    });

    it("puts the view back when the re-import fails after it cleared the canvas", async () => {
        const { view, eventBus, setViewport } = surfaceView();
        view.diagramLoaded();
        const failure = new Error("broken document");

        await expect(
            view.keepAcross(async () => {
                eventBus.fire("diagram.clear");
                throw failure;
            }),
        ).rejects.toBe(failure);

        expect(setViewport).toHaveBeenCalledOnce();
    });

    it("leaves the view alone when the re-import fails before it cleared the canvas", async () => {
        const { view, eventBus, setViewport, selectElementsByIds } = surfaceView();
        view.diagramLoaded();
        const failure = new Error("unclosed tag");

        await expect(
            view.keepAcross(async () => {
                throw failure;
            }),
        ).rejects.toBe(failure);

        expect(setViewport).not.toHaveBeenCalled();
        expect(selectElementsByIds).not.toHaveBeenCalled();
        expect(eventBus.listening("diagram.clear")).toBe(0);
    });

    it("restores nothing on a surface destroyed during the re-import", async () => {
        const { view, setViewport } = surfaceView();
        view.diagramLoaded();

        await view.keepAcross(async () => view.dispose());

        expect(setViewport).not.toHaveBeenCalled();
    });
});

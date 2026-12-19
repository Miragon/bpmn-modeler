import { describe, expect, it, vi } from "vitest";
import { NoModelerError } from "@miragon/bpmn-modeler-types";

import { fakeSurface } from "../../__fixtures__/fakeSurface";
import type { ViewState } from "../../kernel/domain/viewState";
import type { ViewingSurface } from "../../kernel/port/bpmnSurface";
import { bpmnViewerOver } from "./bpmnViewer";

const IMPORTED = { warnings: [] };
const STATE = { viewbox: { x: 1, y: 2, width: 3, height: 4 } } as unknown as ViewState;

function surfaceMembers() {
    return {
        loadDiagram: vi.fn(async () => IMPORTED),
        reloadDiagram: vi.fn(async () => IMPORTED),
        exportDiagram: vi.fn(async () => "<xml/>"),
        getDiagramSvg: vi.fn(async () => "<svg/>"),
        captureViewState: vi.fn(() => STATE),
        applyViewState: vi.fn(),
        setTheme: vi.fn(),
    };
}

describe("bpmnViewerOver", () => {
    it("hands each handle call to the surface", async () => {
        const members = surfaceMembers();
        const viewer = bpmnViewerOver(fakeSurface<ViewingSurface>({}, members).surface);

        await expect(viewer.loadDiagram("<a/>")).resolves.toBe(IMPORTED);
        await expect(viewer.reloadDiagram("<b/>")).resolves.toBe(IMPORTED);
        await expect(viewer.exportDiagram()).resolves.toBe("<xml/>");
        await expect(viewer.getDiagramSvg()).resolves.toBe("<svg/>");
        expect(viewer.captureViewState()).toBe(STATE);
        viewer.applyViewState(STATE);
        viewer.setTheme("dark");

        expect(members.loadDiagram).toHaveBeenCalledWith("<a/>");
        expect(members.reloadDiagram).toHaveBeenCalledWith("<b/>");
        expect(members.applyViewState).toHaveBeenCalledWith(STATE);
        expect(members.setTheme).toHaveBeenCalledWith("dark");
    });

    it("reads the managers live, so they follow the surface's instance", () => {
        let viewport = { id: "first" };
        const live = bpmnViewerOver(
            Object.defineProperties(fakeSurface<ViewingSurface>().surface, {
                viewport: { get: () => viewport },
                selection: { get: () => ({ id: "selection" }) },
                rootElement: { get: () => ({ id: "root" }) },
            }),
        );

        expect(live.viewport).toEqual({ id: "first" });
        viewport = { id: "second" };
        expect(live.viewport).toEqual({ id: "second" });
        expect(live.selection).toEqual({ id: "selection" });
        expect(live.rootElement).toEqual({ id: "root" });
    });

    it("answers services from the surface", () => {
        const canvas = { zoom: vi.fn() };
        const viewer = bpmnViewerOver(fakeSurface<ViewingSurface>({ canvas }).surface);

        expect(viewer.getService("canvas")).toBe(canvas);
    });

    it("destroys the surface, after which services throw NoModelerError", () => {
        const { surface, destroy } = fakeSurface<ViewingSurface>({ canvas: {} });
        const viewer = bpmnViewerOver(surface);

        viewer.destroy();

        expect(destroy).toHaveBeenCalledOnce();
        expect(() => viewer.getService("canvas")).toThrow(NoModelerError);
    });
});

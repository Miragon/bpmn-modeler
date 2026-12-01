import { beforeEach, describe, expect, it, vi } from "vitest";
import { type FittableCanvas, fitCanvasToContent } from "@miragon/bpmn-modeler-browser";

import { DrilldownFit, DrilldownFitModule } from "./drilldownFitModule";

vi.mock("@miragon/bpmn-modeler-browser", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@miragon/bpmn-modeler-browser")>()),
    fitCanvasToContent: vi.fn(() => true),
}));

const canvas: FittableCanvas = { viewbox: vi.fn(), zoom: vi.fn(), getContainer: vi.fn() };

beforeEach(() => {
    vi.mocked(fitCanvasToContent).mockClear();
});

type PlaneRoot = { id: string; businessObject?: { $instanceOf(type: string): boolean } };

function plane(id: string, type = "bpmn:SubProcess"): PlaneRoot {
    return { id, businessObject: { $instanceOf: (t: string) => t === type } };
}

function drilldownFit() {
    const fitViewport = vi.mocked(fitCanvasToContent);
    const handlers: Record<string, (event: { element?: PlaneRoot }) => void> = {};
    let rootSetPriority: number | undefined;
    const eventBus = {
        on: (
            event: string,
            priorityOrCallback: number | (() => void),
            callback?: (event: { element?: PlaneRoot }) => void,
        ) => {
            if (typeof priorityOrCallback === "number") {
                rootSetPriority = priorityOrCallback;
                handlers[event] = callback!;
            } else {
                handlers[event] = priorityOrCallback;
            }
        },
    };
    new DrilldownFit(eventBus, canvas);
    return {
        fitViewport,
        rootSetPriority,
        rootSet: (element: PlaneRoot | undefined) => handlers["root.set"]!({ element }),
        clear: () => handlers["diagram.clear"]!({}),
    };
}

describe("DrilldownFit", () => {
    it("fits after drilldown centering", () => {
        expect(drilldownFit().rootSetPriority).toBe(500);
    });

    it("fits a sub-process plane on its first visit only", () => {
        const { fitViewport, rootSet } = drilldownFit();

        rootSet(plane("sub_plane"));
        rootSet(plane("other_plane"));
        rootSet(plane("sub_plane"));

        expect(fitViewport).toHaveBeenCalledTimes(2);
        expect(fitViewport).toHaveBeenCalledWith(canvas);
    });

    it("ignores the top-level root, which the host positions itself", () => {
        const { fitViewport, rootSet } = drilldownFit();

        rootSet(plane("Process_1", "bpmn:Process"));
        rootSet({ id: "no-business-object" });
        rootSet(undefined);

        expect(fitViewport).not.toHaveBeenCalled();
    });

    it("fits the same plane again after the diagram is cleared", () => {
        const { fitViewport, clear, rootSet } = drilldownFit();

        rootSet(plane("sub_plane"));
        clear();
        rootSet(plane("sub_plane"));

        expect(fitViewport).toHaveBeenCalledTimes(2);
    });

    it("fits through the canvas it injects", () => {
        expect(DrilldownFit.$inject).toEqual(["eventBus", "canvas"]);
    });

    it("registers the service under a stable DI name", () => {
        expect(DrilldownFitModule).toEqual({
            __init__: ["drilldownFit"],
            drilldownFit: ["type", DrilldownFit],
        });
    });
});

import { afterEach, describe, expect, it, vi } from "vitest";

import { CanvasViewportManager } from "../../../kernel/service/viewport";
import { DrilldownFit, DrilldownFitModule } from "./drilldownFitModule";

afterEach(() => {
    vi.restoreAllMocks();
});

type PlaneRoot = { id: string; businessObject?: { $instanceOf(type: string): boolean } };

function plane(id: string, type = "bpmn:SubProcess"): PlaneRoot {
    return { id, businessObject: { $instanceOf: (t: string) => t === type } };
}

function drilldownFit() {
    const fitViewport = vi
        .spyOn(CanvasViewportManager.prototype, "fitViewport")
        .mockReturnValue(true);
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
    new DrilldownFit(eventBus, { get: vi.fn() });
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

    it("registers the service under a stable DI name", () => {
        expect(DrilldownFitModule).toEqual({
            __init__: ["drilldownFit"],
            drilldownFit: ["type", DrilldownFit],
        });
    });
});

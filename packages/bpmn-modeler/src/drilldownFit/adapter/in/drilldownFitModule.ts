import { type FittableCanvas, fitCanvasToContent } from "@miragon/bpmn-modeler-browser";

const AFTER_DRILLDOWN_CENTERING = 500;

interface PlaneRoot {
    id: string;
    businessObject?: { $instanceOf(type: string): boolean };
}

interface RootSetEventBus {
    on(event: string, priority: number, callback: (event: { element?: PlaneRoot }) => void): void;
}

/**
 * Fits a sub-process plane the first time the user drills into it. By the
 * object, not its id: the canvas keeps no position for the plane an import or
 * a co-writer's change draws in the place of a visited one.
 */
export class DrilldownFit {
    static $inject = ["eventBus", "canvas"];

    private readonly seen = new WeakSet<PlaneRoot>();

    constructor(
        eventBus: RootSetEventBus,
        private readonly canvas: FittableCanvas,
    ) {
        // Run after drilldown centering but before callers restore a saved viewbox.
        eventBus.on("root.set", AFTER_DRILLDOWN_CENTERING, ({ element }) =>
            this.onRootSet(element),
        );
    }

    private onRootSet(root: PlaneRoot | undefined): void {
        if (!root || !isSubProcessPlane(root) || this.seen.has(root)) {
            return;
        }
        this.seen.add(root);
        fitCanvasToContent(this.canvas);
    }
}

function isSubProcessPlane(root: PlaneRoot): boolean {
    const businessObject = root.businessObject;
    return (
        typeof businessObject?.$instanceOf === "function" &&
        businessObject.$instanceOf("bpmn:SubProcess")
    );
}

export const DrilldownFitModule = {
    __init__: ["drilldownFit"],
    drilldownFit: ["type", DrilldownFit],
};

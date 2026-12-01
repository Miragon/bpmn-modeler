import type { ViewportManager } from "../../../kernel/port/canvasManagers";
import { CanvasViewportManager } from "../../../kernel/service/viewport";

const AFTER_DRILLDOWN_CENTERING = 500;

interface PlaneRoot {
    id: string;
    businessObject?: { $instanceOf(type: string): boolean };
}

interface RootSetEventBus {
    on(
        event: string,
        priorityOrCallback: number | (() => void),
        callback?: (event: { element?: PlaneRoot }) => void,
    ): void;
}

/** Fits a sub-process plane the first time the user drills into it. */
export class DrilldownFit {
    static $inject = ["eventBus", "injector"];

    private readonly seen = new Set<string>();

    private readonly viewport: ViewportManager;

    constructor(eventBus: RootSetEventBus, injector: { get<T>(name: string): T }) {
        this.viewport = new CanvasViewportManager(<T>(name: string) => injector.get<T>(name));

        // Run after drilldown centering but before callers restore a saved viewbox.
        eventBus.on("root.set", AFTER_DRILLDOWN_CENTERING, ({ element }) =>
            this.onRootSet(element),
        );
        eventBus.on("diagram.clear", () => this.seen.clear());
    }

    private onRootSet(root: PlaneRoot | undefined): void {
        if (!root || !isSubProcessPlane(root) || this.seen.has(root.id)) {
            return;
        }
        this.seen.add(root.id);
        this.viewport.fitViewport();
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

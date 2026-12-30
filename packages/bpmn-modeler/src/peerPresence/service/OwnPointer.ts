import type { CanvasPresence, PolylinePoint } from "@miragon/bpmn-modeler-types";
import type Canvas from "diagram-js/lib/core/Canvas";
import type EventBus from "diagram-js/lib/core/EventBus";

import { isSubProcessPlane, type PlaneRoot } from "../../kernel/domain/planeRoot";
import { diagramPoint } from "../domain/pointer";

type Pointer = CanvasPresence["cursor"];

/** designIQ passes a pointer on no more often. */
const PAUSE_MS = 33;

/** The diagram moves under a resting pointer too. */
const VIEW_CHANGES = ["canvas.viewbox.changed", "root.set", "import.done"];

/** Reports where the surface's own user points, in the coordinates every peer's root view shares. */
export class OwnPointer {
    static $inject = ["eventBus", "canvas"];

    /** Asking the canvas for its root or view before an import would make up a root. */
    private diagram: "none" | "importing" | "open" | "destroyed" = "none";

    constructor(
        private readonly eventBus: EventBus,
        private readonly canvas: Canvas,
    ) {
        eventBus.on("diagram.clear", () => {
            this.diagram = "importing";
        });
        eventBus.on("import.done", ({ error }: { error?: unknown }) => {
            this.diagram = error ? "none" : "open";
        });
        eventBus.on("diagram.destroy", () => {
            this.diagram = "destroyed";
        });
    }

    onMove(listener: (pointer: Pointer) => void): () => void {
        if (this.diagram === "destroyed") return () => undefined;
        const container = this.canvas.getContainer();
        let screen: PolylinePoint | undefined;
        let reported: Pointer = null;
        let pause: ReturnType<typeof setTimeout> | undefined;
        let isDue = false;

        const report = (): void => {
            if (this.diagram === "importing") return;
            const latest = screen ? this.pointAt(screen) : null;
            if (latest?.x === reported?.x && latest?.y === reported?.y) return;
            reported = latest;
            listener(latest);
        };
        const reportInTurn = (): void => {
            if (pause !== undefined) {
                isDue = true;
                return;
            }
            pause = setTimeout(() => {
                pause = undefined;
                if (!isDue) return;
                isDue = false;
                reportInTurn();
            }, PAUSE_MS);
            report();
        };
        const moved = ({ clientX, clientY }: PointerEvent): void => {
            screen = { x: clientX, y: clientY };
            reportInTurn();
        };
        const left = (): void => {
            screen = undefined;
            report();
        };
        const viewChanged = (): void => {
            if (screen) reportInTurn();
        };
        const stop = (): void => {
            clearTimeout(pause);
            container.removeEventListener("pointermove", moved);
            container.removeEventListener("pointerleave", left);
            this.eventBus.off(VIEW_CHANGES, viewChanged);
            this.eventBus.off("diagram.destroy", stop);
        };
        container.addEventListener("pointermove", moved);
        container.addEventListener("pointerleave", left);
        this.eventBus.on(VIEW_CHANGES, viewChanged);
        this.eventBus.on("diagram.destroy", stop);
        return stop;
    }

    private pointAt(screen: PolylinePoint): Pointer {
        if (this.diagram !== "open") return null;
        if (isSubProcessPlane(this.canvas.getRootElement() as PlaneRoot)) return null;
        const { left, top } = this.canvas.getContainer().getBoundingClientRect();
        const { x, y, scale } = this.canvas.viewbox();
        return diagramPoint(screen, { left, top, x, y, scale });
    }
}

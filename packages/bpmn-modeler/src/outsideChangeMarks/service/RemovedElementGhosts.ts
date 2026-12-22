import type Canvas from "diagram-js/lib/core/Canvas";
import type EventBus from "diagram-js/lib/core/EventBus";

import type { OutsideChange } from "../../kernel/domain/outsideChange";
import type { DiagramReloads, ReloadListener } from "../../kernel/service/diagramReloads";

const SVG = "http://www.w3.org/2000/svg";

const LAYER = "outside-change-removed";
const LAYER_ABOVE_ELEMENTS = 1;

/** Long enough to notice; the sheet fades the outline over the same time. */
export const GHOST_MS = 4000;

/** Shows for a moment where a shape was that an outside change removed. */
export class RemovedElementGhosts implements ReloadListener {
    static $inject = ["diagramReloads", "canvas", "eventBus"];

    private readonly shown = new Map<SVGElement, ReturnType<typeof setTimeout>>();

    constructor(
        reloads: Pick<DiagramReloads, "listen">,
        private readonly canvas: Canvas,
        eventBus: EventBus,
    ) {
        reloads.listen(this);
        // The layer lies over every plane, so a ghost must go with the plane it belongs to.
        eventBus.on(["root.set", "diagram.destroy"], () => this.clear());
    }

    reloaded({ removed }: OutsideChange): void {
        const root = this.canvas.getRootElement()?.id;
        const here = removed.filter(({ plane }) => root === plane || root === `${plane}_plane`);
        if (here.length === 0) return;
        const group = document.createElementNS(SVG, "g");
        for (const { bounds } of here) {
            const rect = document.createElementNS(SVG, "rect");
            for (const [name, value] of Object.entries({ ...bounds, rx: 4 })) {
                rect.setAttribute(name, String(value));
            }
            rect.setAttribute("class", "outside-change-ghost");
            group.append(rect);
        }
        this.canvas.getLayer(LAYER, LAYER_ABOVE_ELEMENTS).append(group);
        this.shown.set(
            group,
            setTimeout(() => this.drop(group), GHOST_MS),
        );
    }

    replaced(): void {
        this.clear();
    }

    private clear(): void {
        for (const group of [...this.shown.keys()]) this.drop(group);
    }

    private drop(group: SVGElement): void {
        clearTimeout(this.shown.get(group));
        this.shown.delete(group);
        group.remove();
    }
}

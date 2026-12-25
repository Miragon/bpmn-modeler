import type Canvas from "diagram-js/lib/core/Canvas";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type EventBus from "diagram-js/lib/core/EventBus";

import type { OutsideChange } from "../../kernel/domain/outsideChange";
import type { DiagramReloads, ReloadListener } from "../../kernel/service/diagramReloads";

const SVG = "http://www.w3.org/2000/svg";

const LAYER = "outside-change-removed";
const LAYER_ABOVE_ELEMENTS = 1;

/** A click in the moment of the change was not meant for its ghost. */
export const GHOST_MIN_MS = 4000;

interface Ghost {
    readonly drawing: OutsideChange["removed"][number];
    /** When the user could first see it; unset while its plane was never shown. */
    shownAt?: number;
}

/**
 * Shows where a shape was that an outside change removed, until the user next
 * clicks, selects or edits: a removed shape cannot be selected itself.
 */
export class RemovedElementGhosts implements ReloadListener {
    static $inject = ["diagramReloads", "canvas", "elementRegistry", "eventBus"];

    private ghosts: Ghost[] = [];

    private drawn: SVGElement | undefined;

    constructor(
        private readonly reloads: Pick<DiagramReloads, "listen" | "reloading">,
        private readonly canvas: Canvas,
        private readonly elementRegistry: ElementRegistry,
        eventBus: EventBus,
    ) {
        reloads.listen(this);
        eventBus.on(["element.click", "selection.changed"], () => this.dismiss());
        eventBus.on("commandStack.changed", ({ trigger }: { trigger?: string }) => {
            if (trigger !== "clear") this.dismiss();
        });
        // The layer lies over every plane, so it shows the ghosts of the open one only.
        eventBus.on("root.set", () => {
            if (!reloads.reloading) this.draw();
        });
    }

    reloaded({ removed }: OutsideChange): void {
        this.ghosts = [...this.ghosts, ...removed.map((drawing) => ({ drawing }))].filter(
            ({ drawing: { id, plane } }) =>
                !this.elementRegistry.get(id) &&
                [plane, `${plane}_plane`].some((root) => this.canvas.findRoot(root)),
        );
        this.draw();
    }

    replaced(): void {
        this.ghosts = [];
        this.draw();
    }

    private dismiss(): void {
        // A reload deselects and selects again by itself.
        if (this.reloads.reloading || this.ghosts.length === 0) return;
        const seenBefore = Date.now() - GHOST_MIN_MS;
        this.ghosts = this.ghosts.filter(
            (ghost) => !this.isOnOpenPlane(ghost) || (ghost.shownAt ?? Infinity) > seenBefore,
        );
        this.draw();
    }

    private isOnOpenPlane({ drawing: { plane } }: Ghost): boolean {
        const root = this.canvas.getRootElement()?.id;
        return root === plane || root === `${plane}_plane`;
    }

    private draw(): void {
        this.drawn?.remove();
        this.drawn = undefined;
        const here = this.ghosts.filter((ghost) => this.isOnOpenPlane(ghost));
        if (here.length === 0) return;
        this.drawn = document.createElementNS(SVG, "g");
        for (const ghost of here) {
            ghost.shownAt ??= Date.now();
            const rect = document.createElementNS(SVG, "rect");
            for (const [name, value] of Object.entries({ ...ghost.drawing.bounds, rx: 4 })) {
                rect.setAttribute(name, String(value));
            }
            rect.setAttribute("class", "outside-change-ghost");
            this.drawn.append(rect);
        }
        this.canvas.getLayer(LAYER, LAYER_ABOVE_ELEMENTS).append(this.drawn);
    }
}

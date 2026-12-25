import type Canvas from "diagram-js/lib/core/Canvas";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type EventBus from "diagram-js/lib/core/EventBus";
import type { Connection, Element, Shape } from "diagram-js/lib/model/Types";

import type { OutsideChange } from "../../kernel/domain/outsideChange";
import type { DiagramReloads, ReloadListener } from "../../kernel/service/diagramReloads";

/** The canvas marker of an element an outside change created or changed. */
export const OUTSIDE_CHANGE_MARKER = "outside-change";

interface Outline {
    createOutline(element: Element): unknown;
}

type DrawnElement = Shape | Connection;

/** An external label counts as the element it names. */
const markedAs = (element: Element): string =>
    (element as { labelTarget?: Element }).labelTarget?.id ?? element.id;

/**
 * Marks what outside changes created or changed until the user selects or
 * edits it. The marks are page state: they never reach the model or the
 * command stack.
 */
export class OutsideChangeMarks implements ReloadListener {
    static $inject = ["diagramReloads", "canvas", "elementRegistry", "eventBus", "outline"];

    private readonly marked = new Set<string>();

    /** What the last `elements.changed` named; right before `commandStack.changed` that is the command's. */
    private lastChanged: readonly Element[] = [];

    constructor(
        private readonly reloads: Pick<DiagramReloads, "listen" | "reloading">,
        private readonly canvas: Canvas,
        private readonly elementRegistry: ElementRegistry,
        eventBus: EventBus,
        private readonly outline: Outline,
    ) {
        reloads.listen(this);
        eventBus.on("selection.changed", ({ oldSelection, newSelection }: SelectionChanged) => {
            // The one left too: a change that reached a selected element was seen by then.
            this.clear([...(oldSelection ?? []), ...(newSelection ?? [])]);
        });
        eventBus.on("elements.changed", ({ elements }: { elements: Element[] }) => {
            this.lastChanged = elements;
        });
        eventBus.on("commandStack.changed", ({ trigger }: { trigger?: string }) => {
            if (trigger !== "clear") this.clear(this.lastChanged);
            this.lastChanged = [];
        });
    }

    /** Also puts back the earlier marks, since an import or a patch draws elements anew. */
    reloaded({ created, changed }: OutsideChange): void {
        for (const id of [...created, ...changed]) this.marked.add(id);
        for (const id of this.marked) {
            const element = this.elementRegistry.get(id) as DrawnElement | undefined;
            if (element?.parent) this.mark(element);
            else this.marked.delete(id);
        }
    }

    replaced(): void {
        this.marked.clear();
    }

    private mark(element: DrawnElement): void {
        for (const drawn of [element, ...(element.labels ?? [])]) {
            this.canvas.addMarker(drawn, OUTSIDE_CHANGE_MARKER);
            // The sheet draws a connection's mark on its line.
            if (!("waypoints" in drawn)) this.outline.createOutline(drawn);
        }
    }

    private clear(elements: readonly Element[]): void {
        // A reload deselects and selects again by itself.
        if (this.reloads.reloading) return;
        for (const id of new Set(elements.map(markedAs))) {
            if (!this.marked.delete(id)) continue;
            const element = this.elementRegistry.get(id) as DrawnElement | undefined;
            if (!element) continue;
            for (const drawn of [element, ...(element.labels ?? [])]) {
                this.canvas.removeMarker(drawn, OUTSIDE_CHANGE_MARKER);
            }
        }
    }
}

interface SelectionChanged {
    readonly oldSelection?: readonly Element[];
    readonly newSelection?: readonly Element[];
}

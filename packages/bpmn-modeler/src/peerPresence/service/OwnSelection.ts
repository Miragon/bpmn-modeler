import { DIAGRAM_PATCHED } from "@miragon/bpmn-modeler-types";
import type EventBus from "diagram-js/lib/core/EventBus";
import type Selection from "diagram-js/lib/features/selection/Selection";

import { selectionSetAside } from "../../kernel/domain/dragAcrossImport";
import type { DragContext } from "../../kernel/service/heldDrag";
import { type SelectedElement, selectionIds } from "../domain/selectionIds";

/** A re-import clears the selection and its caller restores it right after. */
const SETTLE_MS = 50;

/** `elements.changed` too: an element can get another id while it stays selected. */
const CHANGES = ["selection.changed", "elements.changed", DIAGRAM_PATCHED, "import.done"];

interface Dragging {
    context(): DragContext | null;
}

interface OptionalServices {
    get<T>(name: string, strict: false): T | null;
}

/** Reports what the surface's own user selects, as the ids peers know it by. */
export class OwnSelection {
    static $inject = ["eventBus", "selection", "injector"];

    constructor(
        private readonly eventBus: EventBus,
        private readonly selection: Selection,
        private readonly injector: OptionalServices,
    ) {}

    onChange(listener: (elementIds: string[]) => void): () => void {
        let reported: string | undefined;
        let settling: ReturnType<typeof setTimeout> | undefined;
        const report = (): void => {
            const ids = selectionIds(this.selected());
            const latest = JSON.stringify(ids);
            if (latest === reported) return;
            reported = latest;
            listener(ids);
        };
        const changed = (): void => {
            clearTimeout(settling);
            settling = setTimeout(report, SETTLE_MS);
        };
        const stop = (): void => {
            clearTimeout(settling);
            this.eventBus.off(CHANGES, changed);
            this.eventBus.off("diagram.destroy", stop);
        };
        this.eventBus.on(CHANGES, changed);
        this.eventBus.on("diagram.destroy", stop);
        return stop;
    }

    /** The others keep seeing what is being dragged. */
    private selected(): readonly SelectedElement[] {
        const selected = this.selection.get() as SelectedElement[];
        if (selected.length > 0) return selected;
        const drag = this.injector.get<Dragging>("dragging", false)?.context();
        return (drag && selectionSetAside(drag)) ?? selected;
    }
}

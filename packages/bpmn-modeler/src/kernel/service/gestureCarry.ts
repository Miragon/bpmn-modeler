import {
    dragAcrossImport,
    elementsHeldByDrag,
    holdsExistingElements,
} from "../domain/dragAcrossImport";
import {
    HOLDS_NOTHING,
    HOLDS_UNKNOWN,
    type HeldElements,
    holdsElements,
} from "../domain/heldInputAcrossPatch";
import { type ImportOutcome, restoresInputAfter } from "../domain/importOutcome";
import type { LocalInputLoss } from "../domain/localInputLoss";
import { isDiagramElement, namedIn } from "../domain/namedElements";
import type { SelectionManager } from "../port/canvasManagers";
import { type DragContext, type HeldDrag, holdDrag, type LiveDiagram } from "./heldDrag";
import type { CapturedInput, ImportCarryParticipant } from "./importCarry";
import type { LiveServices } from "./surfaceCore";

interface Dragging {
    context(): DragContext | null;
    cancel(restore?: boolean): void;
    move(event: MouseEvent, activate?: boolean): void;
}

interface ElementRegistry {
    get(id: string): { readonly id: string } | undefined;
}

interface Canvas {
    getGraphics(element: object): Element;
    getContainer(): HTMLElement;
    viewbox(): { readonly x: number; readonly y: number; readonly scale: number };
}

const NOTHING: CapturedInput = {};

/** The id a patch knows an element by: its business object's; a label shares its target's. */
function diagramIdOf(element: unknown): string {
    const { id, businessObject } = element as { id: string; businessObject?: { id?: unknown } };
    return typeof businessObject?.id === "string" ? businessObject.id : id;
}

interface GestureServices extends LiveServices {
    readonly selection: SelectionManager;
}

/**
 * A drag that runs when an import of an outside change clears the diagram: the
 * import replaces every element, and diagram-js ends a drag only when the diagram
 * is destroyed. A drag {@link dragAcrossImport} carries is ended while its old
 * elements are still drawn and started again, once, on the re-imported elements
 * with the same ids, after the view is restored.
 */
export class GestureCarry implements ImportCarryParticipant {
    constructor(private readonly services: GestureServices) {}

    /** Whether the running drag acts on elements the diagram had before it started. */
    holdsExistingElements(): boolean {
        const context = this.dragging()?.context();
        return context
            ? holdsExistingElements({
                  prefix: context.prefix,
                  hasSource: Boolean(context.data.context?.source),
              })
            : false;
    }

    heldElements(): HeldElements {
        const context = this.dragging()?.context();
        if (!context) {
            return HOLDS_NOTHING;
        }
        const { prefix, payload, data } = context;
        const held = elementsHeldByDrag(prefix, data);
        // The other end of a reconnected flow, what it hovers over, the selection it gives back.
        const remembered = [...namedIn({ payload, data })].filter(isDiagramElement);
        return held ? holdsElements(held.map(diagramIdOf), remembered) : HOLDS_UNKNOWN;
    }

    capture(): CapturedInput {
        const dragging = this.dragging();
        const context = dragging?.context();
        if (!dragging || !context) {
            return NOTHING;
        }
        const decision = dragAcrossImport(context.prefix);
        if (decision.kind === "keep") {
            return NOTHING;
        }
        // A press below the move threshold has moved nothing, so ending it loses no edit.
        if (decision.kind === "end") {
            dragging.cancel(false);
            return context.active
                ? {
                      resume: (outcome) => [
                          {
                              kind: "gesture",
                              drag: context.prefix,
                              reason: restoresInputAfter(outcome) ? "unknownDrag" : "failed",
                          },
                      ],
                  }
                : NOTHING;
        }
        const held = holdDrag({ ...context, prefix: decision.prefix }, this.selectedIds(context));
        // Ended while its old elements are drawn, so its preview and markers go with them.
        dragging.cancel(false);
        return {
            resume: (outcome) => {
                const lost = this.resume(held, outcome);
                return held.active ? lost : [];
            },
        };
    }

    private resume(held: HeldDrag, outcome: ImportOutcome): readonly LocalInputLoss[] {
        const dragging = this.dragging();
        if (!dragging) {
            return [];
        }
        if (!restoresInputAfter(outcome)) {
            return [
                { kind: "gesture", drag: held.prefix, elementId: held.elementId, reason: "failed" },
            ];
        }
        const diagram = this.liveDiagram(dragging);
        this.services.selection.selectElementsByIds([...held.selectedIds]);
        try {
            const lost = held.restart(diagram, this.pressAt(held.localStart));
            if (lost) {
                return [{ kind: "gesture", drag: held.prefix, ...lost }];
            }
            if (held.active && held.pointer && dragging.context()) {
                dragging.move(held.pointer, true);
            }
        } catch (error) {
            dragging.cancel(false);
            throw error;
        }
        return [];
    }

    // A drag past its threshold has taken the selection aside; its end puts it back.
    private selectedIds(context: DragContext): readonly string[] {
        return context.active
            ? (context.payload.previousSelection ?? []).map(({ id }) => id)
            : this.services.selection.getSelectedElementIds();
    }

    // A press at the drag's start in diagram coordinates, wherever the restored view put it.
    private pressAt(localStart: { readonly x: number; readonly y: number }): MouseEvent {
        const canvas = this.service<Canvas>("canvas");
        const viewbox = canvas.viewbox();
        const box = canvas.getContainer().getBoundingClientRect();
        return new MouseEvent("mousedown", {
            clientX: box.left + (localStart.x - viewbox.x) * viewbox.scale,
            clientY: box.top + (localStart.y - viewbox.y) * viewbox.scale,
            button: 0,
            buttons: 1,
        });
    }

    private liveDiagram(dragging: Dragging): LiveDiagram {
        const registry = this.service<ElementRegistry>("elementRegistry");
        const canvas = this.service<Canvas>("canvas");
        return {
            element: (id) => registry.get(id),
            graphics: (element) => canvas.getGraphics(element),
            tool: <T>(name: string) => this.service<T>(name),
            dragRuns: () => dragging.context() !== null,
        };
    }

    private dragging(): Dragging | undefined {
        return this.services.liveService<Dragging>("dragging");
    }

    private service<S>(name: string): S {
        const service = this.services.liveService<S>(name);
        if (service === undefined) {
            throw new Error(`a carried drag needs the ${name} service`);
        }
        return service;
    }
}

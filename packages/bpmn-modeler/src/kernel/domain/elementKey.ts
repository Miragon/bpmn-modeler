import { isModdleElement, type ModdleElement } from "@miragon/bpmn-modeler-diff/domain";

/** The element a DI element draws, when it names one. */
export const drawnElementOf = (di: ModdleElement): ModdleElement | undefined =>
    isModdleElement(di.bpmnElement) ? di.bpmnElement : undefined;

/** An element's key on both sides of a peer's change: its id, or for DI without one the element it draws. */
export function keyOf(element: ModdleElement): string | undefined {
    if (typeof element.id === "string") return element.id;
    const drawn = drawnElementOf(element);
    return drawn?.id === undefined ? undefined : `${element.$type}@${drawn.id}`;
}

/** Whether a moddle type is one of the diagram interchange's, which the canvas draws by geometry. */
export const isDiType = (type: string): boolean => /^(bpmndi|di|dc):/.test(type);

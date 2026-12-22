import { isModdleElement, type ModdleElement } from "@miragon/bpmn-modeler-diff/domain";

import { drawnElementOf, isDiType } from "./elementKey";

/*
 * Which live element each element of an incoming text stands for. One without
 * a live element of its key and type gets a new one, and so does a DI element
 * that draws a new element or another one: bpmn-js never lets a drawn shape
 * take another business object or DI.
 */

export interface PeerTwins {
    /** The element each key of the text stands for after the patch, a live or a new one. */
    readonly twins: ReadonlyMap<string, ModdleElement>;
    /** The keys of the text whose element is new. */
    readonly created: ReadonlySet<string>;
    /** Live elements the text no longer holds, or holds as another type. */
    readonly removed: readonly ModdleElement[];
}

const DIAGRAM = "bpmndi:BPMNDiagram";
const DRAWING_DI: readonly string[] = ["bpmndi:BPMNShape", "bpmndi:BPMNEdge", "bpmndi:BPMNPlane"];

// The root elements a drawn element shows; nothing on the canvas shows any other.
const SHOWN_ROOTS: readonly string[] = ["bpmn:Process", "bpmn:Category"];

function needsNew(
    current: ModdleElement,
    next: ModdleElement,
    live: ReadonlyMap<string, ModdleElement>,
    created: ReadonlySet<string>,
): boolean {
    if (current.$type !== next.$type) return true;
    if (next.$type === DIAGRAM) {
        const drawn = isModdleElement(next.plane) ? drawnElementOf(next.plane)?.id : undefined;
        return drawn !== undefined && created.has(drawn);
    }
    if (!DRAWING_DI.includes(next.$type)) return false;
    const drawn = drawnElementOf(next)?.id;
    return (
        current.isExpanded !== next.isExpanded ||
        (drawn !== undefined && (created.has(drawn) || drawnElementOf(current) !== live.get(drawn)))
    );
}

/** Whether nothing on the canvas shows a root element, a message say, so no change event could name it. */
const shownNowhere = (element: ModdleElement): boolean =>
    isModdleElement(element.$parent) &&
    element.$parent.$type === "bpmn:Definitions" &&
    !isDiType(element.$type) &&
    !SHOWN_ROOTS.includes(element.$type);

/** The twins of `incoming`, new ones made by `create`; or why the full import must run. */
export function peerTwinsOf(
    live: ReadonlyMap<string, ModdleElement>,
    incoming: ReadonlyMap<string, ModdleElement>,
    create: (type: string) => ModdleElement,
): PeerTwins | string {
    const twins = new Map<string, ModdleElement>();
    const created = new Set<string>();
    const removed: ModdleElement[] = [];
    // Definitions hold their diagrams last, so what a DI element draws is known before it.
    for (const [key, next] of incoming) {
        const current = live.get(key);
        if (current && !needsNew(current, next, live, created)) {
            twins.set(key, current);
            continue;
        }
        if (shownNowhere(next)) return `nothing shows ${key}, which is new`;
        created.add(key);
        twins.set(key, create(next.$type));
        if (current) removed.push(current);
    }
    for (const [key, current] of live) {
        if (incoming.has(key)) continue;
        if (shownNowhere(current)) return `nothing shows ${key}, which is gone`;
        removed.push(current);
    }
    return { twins, created, removed };
}

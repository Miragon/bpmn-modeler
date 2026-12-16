import {
    type CrossingEditSides,
    type CrossingEditVerdict,
    elementsMisplacedByMerge,
    flowsDetachedByMerge,
    type LineAlignment,
    mixedBpmnProperties,
} from "@miragon/bpmn-modeler-shared";
import { detectEngineWithNamespaceFallback } from "@miragon/bpmn-modeler-types/domain";

const REFERENCE_ATTRIBUTES = [
    "bpmnElement",
    "sourceRef",
    "targetRef",
    "attachedToRef",
    "default",
    "processRef",
    "messageRef",
    "errorRef",
    "signalRef",
    "escalationRef",
    "dataObjectRef",
    "dataStoreRef",
] as const;

const REFERENCE_ELEMENTS = new Set([
    "incoming",
    "outgoing",
    "flowNodeRef",
    "sourceRef",
    "targetRef",
]);

/**
 * The emulator's stand-in for the core's gate (`BpmnCrossingEditRules`): a
 * merge that changes the engine is refused, then one that mixes both sides'
 * documentation or bend points of one element, then one that detaches a flow,
 * then one that does not parse or holds a fault neither side had, then one
 * that holds an element as neither side made it, in the core gate's order.
 * bpmn-moddle warns for a duplicate id and an unresolved reference; this
 * checks the references above, as attributes and as element text, and no other.
 */
export function admitMergedBpmn(
    merged: string,
    sides: CrossingEditSides,
    alignment: LineAlignment = "myers",
): CrossingEditVerdict {
    const verdict = parsedVerdict(merged, sides);
    if (verdict !== "admitted") return verdict;
    return elementsMisplacedByMerge(merged, sides, alignment).length > 0 ? "invalidMerge" : "admitted";
}

/** Spike #3037 E1: the gate's verdict, `misplaced:<ids>` where the element rule refuses. */
export function mergedBpmnGateReason(
    merged: string,
    sides: CrossingEditSides,
    alignment: LineAlignment,
): string {
    const verdict = parsedVerdict(merged, sides);
    if (verdict !== "admitted") return verdict;
    const misplaced = elementsMisplacedByMerge(merged, sides, alignment);
    return misplaced.length > 0 ? `misplaced:${misplaced.join("+")}` : "admitted";
}

function parsedVerdict(merged: string, sides: CrossingEditSides): CrossingEditVerdict {
    const { ours, theirs } = sides;
    if (detectEngineWithNamespaceFallback(merged) !== detectEngineWithNamespaceFallback(theirs)) {
        return "invalidMerge";
    }
    if (mixedBpmnProperties(merged, sides).length > 0) return "sameProperty";
    if (flowsDetachedByMerge(merged, sides).length > 0) return "invalidMerge";
    const mergedFaults = faultsOf(merged);
    if (mergedFaults?.length === 0) return "admitted";
    const theirsFaults = faultsOf(theirs);
    if (theirsFaults === undefined) return "unreadableDocument";
    if (mergedFaults === undefined) return "invalidMerge";
    const heldFaults = new Set([...(faultsOf(ours) ?? []), ...theirsFaults]);
    return mergedFaults.every((fault) => heldFaults.has(fault)) ? "admitted" : "invalidMerge";
}

function faultsOf(text: string): string[] | undefined {
    const parsed = new DOMParser().parseFromString(text, "application/xml");
    if (parsed.getElementsByTagName("parsererror").length > 0) return undefined;
    const elements = [...parsed.getElementsByTagName("*")];
    const ids = new Set<string>();
    const faults: string[] = [];
    for (const element of elements) {
        const id = element.getAttribute("id");
        if (id === null) continue;
        if (ids.has(id)) faults.push(`duplicate id ${id}`);
        ids.add(id);
    }
    const unresolved = (reference: string, target: string | null) => {
        if (target !== null && !ids.has(target)) faults.push(`unresolved ${reference} ${target}`);
    };
    for (const element of elements) {
        for (const attribute of REFERENCE_ATTRIBUTES) {
            unresolved(attribute, element.getAttribute(attribute));
        }
        if (REFERENCE_ELEMENTS.has(element.localName) && element.children.length === 0) {
            unresolved(element.localName, element.textContent?.trim() ?? null);
        }
    }
    return faults;
}

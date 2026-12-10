const REFERENCE_ATTRIBUTES = [
    "bpmnElement",
    "sourceRef",
    "targetRef",
    "attachedToRef",
    "default",
    "processRef",
] as const;

/**
 * The emulator's stand-in for the core's moddle gate (`mergedBpmnVerdict`),
 * which refuses a merged text that does not parse or warns where neither side
 * did. bpmn-moddle warns for a duplicate id and an unresolved reference, so
 * these and a parse error refuse here; a warning both sides already had does
 * not count.
 */
export function admitsMergedBpmn(merged: string, ours: string, theirs: string): boolean {
    const mergedFaults = faultsOf(merged);
    if (mergedFaults === undefined) return false;
    const heldFaults = new Set([...(faultsOf(ours) ?? []), ...(faultsOf(theirs) ?? [])]);
    return mergedFaults.every((fault) => heldFaults.has(fault));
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
    for (const element of elements) {
        for (const attribute of REFERENCE_ATTRIBUTES) {
            const target = element.getAttribute(attribute);
            if (target !== null && !ids.has(target)) {
                faults.push(`unresolved ${attribute} ${target}`);
            }
        }
    }
    return faults;
}

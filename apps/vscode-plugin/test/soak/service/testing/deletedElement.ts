const blockOf = (tag: string, attribute: string, id: string) =>
    new RegExp(`^ *<${tag} [^>]*\\b${attribute}="${id}"(?:[^>]*/>|[^]*?</${tag}>)\n`, "m");

const flowIdBy = (text: string, end: "sourceRef" | "targetRef", id: string) =>
    new RegExp(`<bpmn:sequenceFlow id="([^"]+)"[^>]* ${end}="${id}"`).exec(text)?.[1];

const edgeOf = (text: string, flowId: string) =>
    blockOf("bpmndi:BPMNEdge", "bpmnElement", flowId).exec(text)?.[0] ?? "";

const lastWaypoint = /^ *<di:waypoint [^>]*\/>\n(?! *<di:waypoint)/m;

/**
 * The text as our editor writes it after the element was deleted: its flows
 * go with it, but for an element between two, whose incoming flow bpmn-js
 * leads on to the next.
 */
export function withoutElement(text: string, id: string): string {
    const incoming = flowIdBy(text, "targetRef", id);
    const outgoing = flowIdBy(text, "sourceRef", id);
    let next = text;
    if (incoming && outgoing) {
        const target = new RegExp(`id="${outgoing}"[^>]* targetRef="([^"]+)"`).exec(text)![1];
        const edge = edgeOf(text, incoming);
        const end = lastWaypoint.exec(edgeOf(text, outgoing))![0];
        next = next
            .replace(edge, edge.replace(lastWaypoint, end))
            .replace(`targetRef="${id}"`, `targetRef="${target}"`)
            .replace(
                `<bpmn:incoming>${outgoing}</bpmn:incoming>`,
                `<bpmn:incoming>${incoming}</bpmn:incoming>`,
            );
    }
    next = next
        .replace(new RegExp(`^ *<bpmn:(\\w+) id="${id}"[^]*?</bpmn:\\1>\n`, "m"), "")
        .replace(blockOf("bpmndi:BPMNShape", "bpmnElement", id), "");
    const gone = incoming && outgoing ? outgoing : (incoming ?? outgoing);
    if (gone === undefined) return next;
    return next
        .replace(blockOf("bpmn:sequenceFlow", "id", gone), "")
        .replace(edgeOf(next, gone), "")
        .replace(new RegExp(`^ *<bpmn:(incoming|outgoing)>${gone}</bpmn:\\1>\n`, "gm"), "");
}

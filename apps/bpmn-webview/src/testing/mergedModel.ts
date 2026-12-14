/** Checks of a model text a line merge wrote, which no single side wrote. */

const MODEL_NS = "http://www.omg.org/spec/BPMN/20100524/MODEL";
const BPMNDI_NS = "http://www.omg.org/spec/BPMN/20100524/DI";
const DC_NS = "http://www.omg.org/spec/DD/20100524/DC";
const DI_NS = "http://www.omg.org/spec/DD/20100524/DI";

export function isWellFormed(xml: string): boolean {
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    return parsed.getElementsByTagName("parsererror").length === 0;
}

/** Every sequence flow's first and last waypoint touch its source's and target's bounds. */
export function edgesTouchTheirShapes(xml: string): boolean {
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    const bounds = new Map<string, { x: number; y: number; width: number; height: number }>();
    for (const shape of parsed.getElementsByTagNameNS(BPMNDI_NS, "BPMNShape")) {
        const own = [...shape.children].find(
            (child) => child.namespaceURI === DC_NS && child.localName === "Bounds",
        );
        if (!own) continue;
        bounds.set(shape.getAttribute("bpmnElement") ?? "", {
            x: Number(own.getAttribute("x")),
            y: Number(own.getAttribute("y")),
            width: Number(own.getAttribute("width")),
            height: Number(own.getAttribute("height")),
        });
    }
    const flows = new Map<string, { source: string; target: string }>();
    for (const flow of parsed.getElementsByTagNameNS(MODEL_NS, "sequenceFlow")) {
        flows.set(flow.getAttribute("id") ?? "", {
            source: flow.getAttribute("sourceRef") ?? "",
            target: flow.getAttribute("targetRef") ?? "",
        });
    }
    const touches = (point: Element | undefined, shapeId: string): boolean => {
        const box = bounds.get(shapeId);
        if (!point || !box) return false;
        const x = Number(point.getAttribute("x"));
        const y = Number(point.getAttribute("y"));
        return (
            x >= box.x - 2 &&
            x <= box.x + box.width + 2 &&
            y >= box.y - 2 &&
            y <= box.y + box.height + 2
        );
    };
    return [...parsed.getElementsByTagNameNS(BPMNDI_NS, "BPMNEdge")].every((edge) => {
        const flow = flows.get(edge.getAttribute("bpmnElement") ?? "");
        const waypoints = [...edge.getElementsByTagNameNS(DI_NS, "waypoint")];
        return (
            flow !== undefined &&
            touches(waypoints[0], flow.source) &&
            touches(waypoints[waypoints.length - 1], flow.target)
        );
    });
}

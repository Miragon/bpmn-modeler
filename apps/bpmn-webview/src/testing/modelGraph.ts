const MODEL_NS = "http://www.omg.org/spec/BPMN/20100524/MODEL";
const FLOW_NODE_TAG = /(?:task|event|gateway)$|^(?:subProcess|callActivity|transaction)$/i;

export interface GraphNode {
    readonly id: string;
    /** The element's local name, such as `userTask`. */
    readonly kind: string;
    readonly outgoing: number;
}

export interface GraphFlow {
    readonly id: string;
    readonly source: string;
    readonly target: string;
}

/** A model's flow nodes and the flows between them, read from its text, each sorted by id. */
export interface ModelGraph {
    readonly nodes: readonly GraphNode[];
    readonly flows: readonly GraphFlow[];
    /** A node's flows and the nodes at their other ends; a flow's ends and the flows at them. */
    neighbours(id: string): ReadonlySet<string>;
}

export function modelGraph(xml: string): ModelGraph {
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    const elements = [...parsed.getElementsByTagNameNS(MODEL_NS, "*")];
    const flows = elements
        .filter((element) => element.hasAttribute("sourceRef") && element.hasAttribute("targetRef"))
        .map((element) => ({
            id: element.getAttribute("id") ?? "",
            source: element.getAttribute("sourceRef") ?? "",
            target: element.getAttribute("targetRef") ?? "",
        }))
        .sort(byId);
    const nodes = elements
        .filter((element) => element.hasAttribute("id") && FLOW_NODE_TAG.test(element.localName))
        .map((element) => {
            const id = element.getAttribute("id") ?? "";
            return {
                id,
                kind: element.localName,
                outgoing: flows.filter((flow) => flow.source === id).length,
            };
        })
        .sort(byId);
    const flowsAt = (nodeId: string) =>
        flows.filter((flow) => flow.source === nodeId || flow.target === nodeId);
    const neighbours = new Map<string, Set<string>>();
    for (const node of nodes) {
        neighbours.set(
            node.id,
            new Set(flowsAt(node.id).flatMap((flow) => [flow.id, flow.source, flow.target])),
        );
    }
    for (const flow of flows) {
        neighbours.set(
            flow.id,
            new Set([
                flow.source,
                flow.target,
                ...[flow.source, flow.target].flatMap((end) => flowsAt(end).map((at) => at.id)),
            ]),
        );
    }
    for (const [id, linked] of neighbours) linked.delete(id);
    return {
        nodes,
        flows,
        neighbours: (id) => neighbours.get(id) ?? new Set(),
    };
}

function byId(a: { readonly id: string }, b: { readonly id: string }): number {
    return a.id.localeCompare(b.id);
}

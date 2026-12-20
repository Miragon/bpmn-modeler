import { boxIn, type RouteBox, type RoutePoint } from "./routeRelay";
import { textReading } from "./textReading";
import { xmlAttribute, xmlTags } from "./xmlTags";

interface ShapeDrawing {
    readonly bounds: RouteBox;
    readonly expanded: boolean;
    /** `isHorizontal`, which only a pool or lane sets. */
    readonly horizontal: boolean;
}

export interface EdgeDrawing {
    readonly points: readonly RoutePoint[];
    /** The first waypoint tag's start and the last one's end. */
    readonly start: number;
    readonly end: number;
    readonly firstTag: string;
    /** What stands between two waypoint tags: a line break and the indent. */
    readonly separator: string;
}

export interface FlowEnds {
    /** The local name of the flow's BPMN element. */
    readonly type: string;
    readonly source: string;
    readonly target: string;
}

/** A text's elements, flows, shapes and routes, by the ids it gives them. */
export interface RouteDrawing {
    readonly types: ReadonlyMap<string, string>;
    readonly flows: ReadonlyMap<string, FlowEnds>;
    readonly shapes: ReadonlyMap<string, ShapeDrawing>;
    readonly edges: ReadonlyMap<string, EdgeDrawing>;
    /** The process each element lies in. */
    readonly processOf: ReadonlyMap<string, string>;
    /** The pool drawing each process. */
    readonly poolOf: ReadonlyMap<string, string>;
}

const DI_TAGS = new Set([
    "BPMNDiagram",
    "BPMNPlane",
    "BPMNShape",
    "BPMNEdge",
    "BPMNLabel",
    "BPMNLabelStyle",
    "Bounds",
    "Font",
    "waypoint",
]);

const numberIn = (attributes: string, name: string) => Number(xmlAttribute(attributes, name));

interface OpenEdge {
    readonly id: string;
    readonly points: RoutePoint[];
    readonly tags: { start: number; end: number }[];
}

function edgeDrawing(text: string, { points, tags }: OpenEdge): EdgeDrawing | undefined {
    const [first, second] = tags;
    if (!first) return undefined;
    return {
        points,
        start: first.start,
        end: tags[tags.length - 1].end,
        firstTag: text.slice(first.start, first.end),
        separator: second ? text.slice(first.end, second.start) : "\n",
    };
}

/** One pass over `text`. */
export function routeDrawing(text: string): RouteDrawing {
    const types = new Map<string, string>();
    const flows = new Map<string, FlowEnds>();
    const shapes = new Map<string, ShapeDrawing>();
    const edges = new Map<string, EdgeDrawing>();
    const processOf = new Map<string, string>();
    const poolOf = new Map<string, string>();
    const processes: string[] = [];
    let shape: { id: string; expanded: boolean; horizontal: boolean } | undefined;
    let edge: OpenEdge | undefined;
    for (const tag of xmlTags(text)) {
        const { localName, attributes } = tag;
        if (tag.closing) {
            if (localName === "process") processes.pop();
            if (localName === "BPMNShape") shape = undefined;
            if (localName === "BPMNEdge" && edge) {
                const drawn = edgeDrawing(text, edge);
                if (drawn) edges.set(edge.id, drawn);
                edge = undefined;
            }
        } else if (localName === "BPMNShape") {
            const id = xmlAttribute(attributes, "bpmnElement");
            shape =
                id === undefined || tag.selfClosing
                    ? undefined
                    : {
                          id,
                          expanded: xmlAttribute(attributes, "isExpanded") === "true",
                          horizontal: xmlAttribute(attributes, "isHorizontal") !== "false",
                      };
        } else if (localName === "Bounds" && shape) {
            const { id, expanded, horizontal } = shape;
            shapes.set(id, {
                bounds: boxIn(attributes),
                expanded,
                horizontal,
            });
            // A label's bounds come after the shape's own.
            shape = undefined;
        } else if (localName === "BPMNEdge") {
            const id = xmlAttribute(attributes, "bpmnElement");
            edge = id === undefined || tag.selfClosing ? undefined : { id, points: [], tags: [] };
        } else if (localName === "waypoint" && edge) {
            edge.points.push({ x: numberIn(attributes, "x"), y: numberIn(attributes, "y") });
            edge.tags.push({ start: tag.start, end: tag.end });
        } else if (!DI_TAGS.has(localName)) {
            const id = xmlAttribute(attributes, "id");
            if (id === undefined) continue;
            types.set(id, localName);
            const process = processes[processes.length - 1];
            if (process !== undefined) processOf.set(id, process);
            if (localName === "process" && !tag.selfClosing) processes.push(id);
            const processRef = xmlAttribute(attributes, "processRef");
            if (localName === "participant" && processRef !== undefined) poolOf.set(processRef, id);
            const source = xmlAttribute(attributes, "sourceRef");
            const target = xmlAttribute(attributes, "targetRef");
            if (source !== undefined && target !== undefined) {
                flows.set(id, { type: localName, source, target });
            }
        }
    }
    return { types, flows, shapes, edges, processOf, poolOf };
}

const ROUTE_TAGS = new Set(["BPMNEdge", "waypoint"]);

/** Every line an edge or a waypoint starts on, in order: a side whose lines equal the base's changed no route. */
export function routeLines(text: string): string {
    const { lines, tags, tagLines } = textReading(text);
    const routeLineSet = new Set(
        tags.flatMap((tag, at) =>
            !tag.closing && ROUTE_TAGS.has(tag.localName) ? [tagLines[at]] : [],
        ),
    );
    return [...routeLineSet].map((line) => lines[line]).join("\n");
}

/** Whether the pool `elementId` lies in is laid horizontally; a process without a pool is. */
export function isHorizontalAt(drawing: RouteDrawing, elementId: string): boolean {
    const process = drawing.processOf.get(elementId);
    const pool = process === undefined ? undefined : drawing.poolOf.get(process);
    return pool === undefined ? true : (drawing.shapes.get(pool)?.horizontal ?? true);
}

import { commentAndCdataRanges, isInsideRanges } from "@miragon/bpmn-modeler-types/domain";

interface Box {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

interface Point {
    readonly x: number;
    readonly y: number;
}

interface FlowEnds {
    readonly source: string;
    readonly target: string;
}

// bpmn-js docks a flow on its shape's outline; a rounded coordinate may lie just off it.
const TOUCH_TOLERANCE = 2;

// XML allows no "<" inside a tag, so a tag that never closes is read only up to the next one.
// A name split anywhere or a scan past the next "<" would backtrack polynomially.
const TAG = /<\/?([\w.:-]+)(\s(?:"[^"<]*"|'[^'<]*'|[^'"<>])*)?\/?>/g;

function localName(qualifiedName: string): string {
    return qualifiedName.slice(qualifiedName.lastIndexOf(":") + 1);
}

const attributePattern = (name: string) => new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`);

const ATTRIBUTES = {
    id: attributePattern("id"),
    bpmnElement: attributePattern("bpmnElement"),
    sourceRef: attributePattern("sourceRef"),
    targetRef: attributePattern("targetRef"),
    x: attributePattern("x"),
    y: attributePattern("y"),
    width: attributePattern("width"),
    height: attributePattern("height"),
} as const;

function attribute(attributes: string, name: keyof typeof ATTRIBUTES): string | undefined {
    const match = ATTRIBUTES[name].exec(attributes);
    return match ? (match[1] ?? match[2]) : undefined;
}

function touches(point: Point | undefined, box: Box | undefined): boolean {
    if (!point || !box) return false;
    return (
        point.x >= box.x - TOUCH_TOLERANCE &&
        point.x <= box.x + box.width + TOUCH_TOLERANCE &&
        point.y >= box.y - TOUCH_TOLERANCE &&
        point.y <= box.y + box.height + TOUCH_TOLERANCE
    );
}

/**
 * Whether each drawn flow's first waypoint touches its source's bounds and its
 * last its target's, by flow id: every element with a `sourceRef` and a
 * `targetRef` attribute that a `BPMNEdge` draws. A shape's bounds are its
 * first `Bounds`, which the DI schema puts before its label's. A closing tag
 * has no attributes, so it ends the shape or edge it closes.
 */
function flowAttachments(text: string): Map<string, boolean> {
    const hidden = commentAndCdataRanges(text);
    const shapes = new Map<string, Box>();
    const edges = new Map<string, Point[]>();
    const flows = new Map<string, FlowEnds>();
    let shapeElement: string | undefined;
    let edgePoints: Point[] = [];
    for (const match of text.matchAll(TAG)) {
        if (isInsideRanges(hidden, match.index)) continue;
        const name = localName(match[1]);
        const attributes = match[2] ?? "";
        if (name === "BPMNShape") {
            shapeElement = attribute(attributes, "bpmnElement");
        } else if (name === "Bounds" && shapeElement !== undefined) {
            shapes.set(shapeElement, {
                x: Number(attribute(attributes, "x")),
                y: Number(attribute(attributes, "y")),
                width: Number(attribute(attributes, "width")),
                height: Number(attribute(attributes, "height")),
            });
            shapeElement = undefined;
        } else if (name === "BPMNEdge") {
            edgePoints = [];
            const flowId = attribute(attributes, "bpmnElement");
            if (flowId !== undefined) edges.set(flowId, edgePoints);
        } else if (name === "waypoint") {
            edgePoints.push({
                x: Number(attribute(attributes, "x")),
                y: Number(attribute(attributes, "y")),
            });
        } else {
            const source = attribute(attributes, "sourceRef");
            const target = attribute(attributes, "targetRef");
            if (source !== undefined && target !== undefined) {
                flows.set(attribute(attributes, "id") ?? "", { source, target });
            }
        }
    }
    const attachments = new Map<string, boolean>();
    for (const [flowId, points] of edges) {
        const ends = flows.get(flowId);
        if (!ends) continue;
        attachments.set(
            flowId,
            touches(points[0], shapes.get(ends.source)) &&
                touches(points[points.length - 1], shapes.get(ends.target)),
        );
    }
    return attachments;
}

/**
 * The flows a line merge drew detached from their shapes: each flow that every
 * side drawing it drew touching both its shapes, and `merged` draws off one.
 * A flow a side already drew detached is left alone, so a file that had one
 * still merges.
 */
export function flowsDetachedByMerge(
    merged: string,
    sides: { readonly ours: string; readonly theirs: string },
): string[] {
    const detachedInMerged = [...flowAttachments(merged)]
        .filter(([, attached]) => !attached)
        .map(([flowId]) => flowId);
    if (detachedInMerged.length === 0) return [];
    const drawnBySides = [flowAttachments(sides.ours), flowAttachments(sides.theirs)];
    return detachedInMerged.filter((flowId) => {
        const drawn = drawnBySides.flatMap((side) => side.get(flowId) ?? []);
        return drawn.length > 0 && drawn.every(Boolean);
    });
}

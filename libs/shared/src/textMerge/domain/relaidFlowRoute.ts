import {
    getCirclePath,
    getDiamondPath,
    getRectPath,
    getRoundRectPath,
} from "bpmn-js/lib/draw/BpmnRenderUtil";
import BpmnLayouter from "bpmn-js/lib/features/modeling/BpmnLayouter";
import DefaultRenderer from "diagram-js/lib/draw/DefaultRenderer";
import {
    getMovedSourceAnchor,
    getMovedTargetAnchor,
} from "diagram-js/lib/features/modeling/cmd/helper/AnchorsHelper";
import CroppingConnectionDocking from "diagram-js/lib/layout/CroppingConnectionDocking";
import { getIntersections } from "diagram-js/lib/layout/LayoutUtil";

export interface RoutePoint {
    readonly x: number;
    readonly y: number;
}

/** A flow's end as the merged text draws it. */
export interface RouteEnd {
    /** The local name of the BPMN element, such as `task` or `exclusiveGateway`. */
    readonly type: string;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    /** An expanded sub-process lays its flows straight first. */
    readonly expanded?: boolean;
    /** The move the re-laying side made of this end; the bounds above are after it. */
    readonly delta?: RoutePoint;
}

export interface FlowRouteInput {
    readonly flowType: string;
    /** The route to re-lay, as the other side left it. */
    readonly route: readonly RoutePoint[];
    readonly source: RouteEnd;
    readonly target: RouteEnd;
    /** The direction of the pool the flow lies in; a process without a pool is horizontal. */
    readonly horizontal: boolean;
}

// BpmnRenderer's radii: getShapePath does not export them.
const TASK_BORDER_RADIUS = 10;

const SUPER_TYPES: Readonly<Record<string, readonly string[]>> = {
    task: ["Activity"],
    userTask: ["Activity"],
    serviceTask: ["Activity"],
    scriptTask: ["Activity"],
    businessRuleTask: ["Activity"],
    sendTask: ["Activity"],
    receiveTask: ["Activity"],
    manualTask: ["Activity"],
    callActivity: ["Activity", "CallActivity"],
    subProcess: ["Activity", "SubProcess"],
    transaction: ["Activity", "SubProcess"],
    adHocSubProcess: ["Activity", "SubProcess"],
    startEvent: ["Event"],
    endEvent: ["Event"],
    intermediateCatchEvent: ["Event"],
    intermediateThrowEvent: ["Event"],
    exclusiveGateway: ["Gateway"],
    inclusiveGateway: ["Gateway"],
    parallelGateway: ["Gateway"],
    complexGateway: ["Gateway"],
    eventBasedGateway: ["Gateway"],
};

interface StandInElement {
    readonly businessObject: { $instanceOf(type: string): boolean };
}

// An XML local name starts lowercase, its moddle type uppercase.
const typeOf = (localName: string) => `bpmn:${localName[0].toUpperCase()}${localName.slice(1)}`;

const standInOf = (localName: string, supers: readonly string[] = []): StandInElement => ({
    businessObject: {
        $instanceOf: (type) => [localName, ...supers].some((name) => type === typeOf(name)),
    },
});

/** bpmn-js's outline of a shape: BpmnRenderer.getShapePath for the types a flow can end at. */
function shapePath(shape: RouteEnd): string {
    const supers = SUPER_TYPES[shape.type] ?? [];
    if (supers.includes("Event")) return getCirclePath(shape);
    if (supers.includes("Activity")) return getRoundRectPath(shape, TASK_BORDER_RADIUS);
    if (supers.includes("Gateway")) return getDiamondPath(shape);
    return getRectPath(shape);
}

const DOCKING_TOLERANCE = 1;

function onOutline(outline: string, { x, y }: RoutePoint): boolean {
    const t = DOCKING_TOLERANCE;
    const square = `M${x - t},${y - t}L${x + t},${y - t}L${x + t},${y + t}L${x - t},${y + t}Z`;
    return getIntersections(outline, square).length > 0;
}

const connectionPath = (connection: unknown): string =>
    DefaultRenderer.prototype.getConnectionPath.call(undefined, connection as never) as string;

/**
 * A sequence flow's route after a move of one end, as bpmn-js lays it out on
 * that move: MoveHelper's anchor (the old docking point plus the delta), then
 * BpmnLayouter (repairConnection, withoutRedundantPoints) on `route`, cropped
 * at the outline of each end as BpmnUpdater does. `undefined` where bpmn-js
 * would not dock an end, or for a flow or end it is not known to lay out the
 * same way here: another flow type, a boundary event's flow, an unknown type,
 * both ends moved.
 */
export function relaidFlowRoute({
    flowType,
    route,
    source,
    target,
    horizontal,
}: FlowRouteInput): RoutePoint[] | undefined {
    if (flowType !== "sequenceFlow" || route.length < 2) return undefined;
    if (!(source.type in SUPER_TYPES) || !(target.type in SUPER_TYPES)) return undefined;
    if (source.type === "boundaryEvent" || (source.delta && target.delta)) return undefined;
    const parent = {
        ...standInOf(horizontal ? "Process" : "Participant"),
        di: { isHorizontal: horizontal },
    };
    const shapeOf = (end: RouteEnd) => ({
        ...standInOf(end.type, SUPER_TYPES[end.type]),
        type: end.type,
        x: end.x,
        y: end.y,
        width: end.width,
        height: end.height,
        di: { isExpanded: end.expanded ?? false },
        parent,
    });
    const sourceShape = shapeOf(source);
    const targetShape = shapeOf(target);
    const connection = {
        ...standInOf(flowType),
        source: sourceShape,
        target: targetShape,
        waypoints: route.map(({ x, y }) => ({ x, y })),
    };
    const connectionStart = source.delta && getMovedSourceAnchor(connection, sourceShape, source.delta);
    const connectionEnd = target.delta && getMovedTargetAnchor(connection, targetShape, target.delta);
    // The registry only answers a pool's direction, which the parent above already gives.
    const layouter = new BpmnLayouter({ find: () => undefined });
    connection.waypoints = layouter.layoutConnection(connection as never, {
        connectionStart,
        connectionEnd,
    } as never);
    const docking = new CroppingConnectionDocking(
        undefined as never,
        {
            getShapePath: (shape: RouteEnd) => shapePath(shape),
            getConnectionPath: connectionPath,
        } as never,
    );
    // bpmn-js keeps an end its outline does not cross, as when the route leaves along a tangent.
    const docks = (shape: typeof sourceShape, start: boolean) => {
        const { point, actual } = docking.getDockingPoint(connection, shape, start);
        return point !== actual || onOutline(shapePath(shape), point);
    };
    if (!docks(sourceShape, true) || !docks(targetShape, false)) return undefined;
    const cropped = docking.getCroppedWaypoints(connection, sourceShape, targetShape) as RoutePoint[];
    return cropped.map(({ x, y }) => ({ x, y }));
}

import type { RelaidEnd, RouteBox, RoutePoint, RouteRelay } from "@miragon/bpmn-modeler-shared";
import type { FlowRouteLayoutPort } from "@miragon/bpmn-modeler-shared/crossingEdit";
import {
    getCirclePath,
    getDiamondPath,
    getRectPath,
    getRoundRectPath,
} from "bpmn-js/lib/draw/BpmnRenderUtil";
import BpmnLayouter from "bpmn-js/lib/features/modeling/BpmnLayouter";
import ImportDockingFix from "bpmn-js/lib/features/modeling/behavior/ImportDockingFix";
import DefaultRenderer from "diagram-js/lib/draw/DefaultRenderer";
import {
    getMovedSourceAnchor,
    getMovedTargetAnchor,
} from "diagram-js/lib/features/modeling/cmd/helper/AnchorsHelper";
import CroppingConnectionDocking from "diagram-js/lib/layout/CroppingConnectionDocking";
import { getIntersections } from "diagram-js/lib/layout/LayoutUtil";
import { getNewAttachPoint } from "diagram-js/lib/util/AttachUtil";

// BpmnRenderer's radius: getShapePath does not export it.
const TASK_BORDER_RADIUS = 10;

const DOCKING_TOLERANCE = 1;

const SUPER_TYPES: ReadonlyMap<string, readonly string[]> = new Map(
    Object.entries({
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
    }),
);

type Docked = RoutePoint & { original?: RoutePoint };

interface StandInElement {
    readonly businessObject: { $instanceOf(type: string): boolean };
}

interface StandInShape extends StandInElement, RouteBox {
    readonly type: string;
}

// An XML local name starts lowercase, its moddle type uppercase.
const moddleTypeOf = (localName: string) =>
    `bpmn:${localName[0].toUpperCase()}${localName.slice(1)}`;

const standInOf = (localName: string, supers: readonly string[] = []): StandInElement => ({
    businessObject: {
        $instanceOf: (type) => [localName, ...supers].some((name) => type === moddleTypeOf(name)),
    },
});

/** BpmnRenderer.getShapePath for the types a sequence flow can end at. */
function shapePath(shape: StandInShape): string {
    const supers = SUPER_TYPES.get(shape.type) ?? [];
    if (supers.includes("Event")) return getCirclePath(shape);
    if (supers.includes("Activity")) return getRoundRectPath(shape, TASK_BORDER_RADIUS);
    if (supers.includes("Gateway")) return getDiamondPath(shape);
    return getRectPath(shape);
}

function onOutline(outline: string, { x, y }: RoutePoint): boolean {
    const t = DOCKING_TOLERANCE;
    const square = `M${x - t},${y - t}L${x + t},${y - t}L${x + t},${y + t}L${x - t},${y + t}Z`;
    return getIntersections(outline, square).length > 0;
}

const connectionPath = (connection: unknown): string =>
    DefaultRenderer.prototype.getConnectionPath.call(undefined, connection as never) as string;

const withoutDockings = (route: readonly RoutePoint[]): Docked[] =>
    route.map(({ x, y }) => ({ x, y }));

/**
 * The docking points bpmn-js gives a route's ends on import (ImportDockingFix:
 * where the end segment's line crosses the centre cross of its shape), which
 * a bend keeps and a move then shifts.
 */
function importedDockings(
    route: readonly RoutePoint[],
    source: RouteBox,
    target: RouteBox,
): RoutePoint[] {
    let fix: ((event: { element: unknown }) => void) | undefined;
    new ImportDockingFix({
        on: (event: string, listener: typeof fix) => {
            if (event === "bpmnElement.added") fix = listener;
        },
    } as never);
    const connection = { source, target, waypoints: withoutDockings(route) };
    fix?.({ element: connection });
    const ends = [connection.waypoints[0], connection.waypoints[route.length - 1]];
    return ends.map(({ x, y, original }) => (original ? { ...original } : { x, y }));
}

/**
 * The route bpmn-js lays for a sequence flow when one of its ends moves:
 * MoveHelper's anchor (the docking point plus the delta), then BpmnLayouter
 * (repairConnection, withoutRedundantPoints) on the kept route, cropped at the
 * outline of each end as BpmnUpdater does. It builds bpmn-js's services with
 * stand-ins: the elements, a registry that only a pool's direction would ask
 * (the parent stand-in answers it), an event bus for ImportDockingFix's
 * listener, and DefaultRenderer's connection path called on its prototype.
 */
export class BpmnJsFlowRouteLayout implements FlowRouteLayoutPort {
    relaidRoute(relay: RouteRelay): readonly RoutePoint[] | undefined {
        const { flowType, keptRoute, baseRoute, source, target, horizontal } = relay;
        if (flowType !== "sequenceFlow" || keptRoute.length < 2 || baseRoute.length < 2) {
            return undefined;
        }
        if (!SUPER_TYPES.has(source.type) || !SUPER_TYPES.has(target.type)) return undefined;
        const relaying = [source, target].filter((end) => end.movedBy === "relaying");
        if (relaying.length !== 1) return undefined;
        const parent = {
            ...standInOf(horizontal ? "process" : "participant"),
            di: { isHorizontal: horizontal },
        };
        const shapeOf = (end: RelaidEnd) => ({
            ...standInOf(end.type, SUPER_TYPES.get(end.type)),
            type: end.type,
            ...end.after,
            di: { isExpanded: end.expanded },
            parent,
        });
        const [sourceShape, targetShape] = [shapeOf(source), shapeOf(target)];
        const waypoints = withoutDockings(keptRoute);
        const [sourceDocking, targetDocking] = importedDockings(
            baseRoute,
            source.before,
            target.before,
        ).map((docking, index) => {
            const end = index === 0 ? source : target;
            return end.movedBy === "kept"
                ? getNewAttachPoint(docking, end.before, end.after)
                : docking;
        });
        waypoints[0].original = sourceDocking;
        waypoints[waypoints.length - 1].original = targetDocking;
        const connection = {
            ...standInOf(flowType),
            source: sourceShape,
            target: targetShape,
            waypoints,
        };
        const delta = (end: RelaidEnd) => ({
            x: end.after.x - end.before.x,
            y: end.after.y - end.before.y,
        });
        const hints = {
            connectionStart:
                source.movedBy === "relaying"
                    ? getMovedSourceAnchor(connection, sourceShape, delta(source))
                    : undefined,
            connectionEnd:
                target.movedBy === "relaying"
                    ? getMovedTargetAnchor(connection, targetShape, delta(target))
                    : undefined,
        };
        const layouter = new BpmnLayouter({ find: () => undefined } as never);
        connection.waypoints = layouter.layoutConnection(
            connection as never,
            hints as never,
        ) as Docked[];
        const docking = new CroppingConnectionDocking(
            undefined as never,
            { getShapePath: shapePath, getConnectionPath: connectionPath } as never,
        );
        // bpmn-js keeps an end its outline does not cross, as when the route leaves along a tangent.
        const docks = (shape: StandInShape, start: boolean) => {
            const { point, actual } = docking.getDockingPoint(
                connection as never,
                shape as never,
                start,
            );
            return point !== actual || onOutline(shapePath(shape), point);
        };
        if (!docks(sourceShape, true) || !docks(targetShape, false)) return undefined;
        const cropped = docking.getCroppedWaypoints(
            connection as never,
            sourceShape as never,
            targetShape as never,
        ) as RoutePoint[];
        return cropped.map(({ x, y }) => ({ x, y }));
    }
}

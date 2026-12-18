import type { PolylinePoint } from "@miragon/bpmn-modeler-types/domain";

export type RoutePoint = PolylinePoint;

export interface RouteBox {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

/** One end of a flow whose route is re-laid. */
export interface RelaidEnd {
    /** The local name of the BPMN element, such as `task` or `exclusiveGateway`. */
    readonly type: string;
    /** The end's bounds on the base. */
    readonly before: RouteBox;
    /** The end's bounds after both edits. */
    readonly after: RouteBox;
    /** An expanded sub-process, which bpmn-js lays its flows straight to first. */
    readonly expanded: boolean;
    /**
     * The side that moved this end: the side whose move is re-laid, or the
     * side whose route is kept, which moved its docking point with it.
     */
    readonly movedBy?: "relaying" | "kept";
}

/**
 * A flow both sides re-drew, at least one by a move of an end: the route one
 * side left (`keptRoute`), to be re-laid for the end the other side moved, as
 * one modeler that played the kept side's edit first lays it.
 */
export interface RouteRelay {
    readonly flowId: string;
    /** The local name of the flow's BPMN element. */
    readonly flowType: string;
    readonly baseRoute: readonly RoutePoint[];
    readonly keptRoute: readonly RoutePoint[];
    readonly source: RelaidEnd;
    readonly target: RelaidEnd;
    /** The direction of the pool the flow lies in; a process without a pool is horizontal. */
    readonly horizontal: boolean;
}

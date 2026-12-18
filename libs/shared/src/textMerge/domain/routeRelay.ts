import type { PolylinePoint } from "@miragon/bpmn-modeler-types/domain";

import { xmlAttribute } from "./xmlTags";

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

export const sameBox = (a: RouteBox, b: RouteBox): boolean =>
    a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

export const sameSize = (a: RouteBox, b: RouteBox): boolean =>
    a.width === b.width && a.height === b.height;

/** A box from its four attribute values, `NaN` where one is missing. */
export const boxOf = (valueOf: (name: keyof RouteBox) => string | undefined): RouteBox => ({
    x: Number(valueOf("x")),
    y: Number(valueOf("y")),
    width: Number(valueOf("width")),
    height: Number(valueOf("height")),
});

/** A `Bounds` tag's box from its attribute text. */
export const boxIn = (attributes: string): RouteBox =>
    boxOf((name) => xmlAttribute(attributes, name));

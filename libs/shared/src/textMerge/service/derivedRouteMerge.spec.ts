import { describe, expect, it } from "vitest";

import {
    base,
    MOVED_BOTH_ENDS_ROUTE,
    MOVED_SOURCE_ROUTE,
    MOVED_TARGET_ROUTE,
    oursMovedSource,
    point,
    theirsMovedTarget,
} from "../../testing/flowRouteDrawings";
import type { RoutePoint, RouteRelay } from "../domain/routeRelay";
import type { FlowRouteLayoutPort } from "../port/FlowRouteLayoutPort";
import { mergeCrossingEditDerivingRoutes } from "./derivedRouteMerge";

const samePoints = (a: readonly RoutePoint[], b: readonly RoutePoint[]) =>
    a.length === b.length && a.every((p, index) => p.x === b[index].x && p.y === b[index].y);

/** Lays a crossed route as `route`, and a move alone on the base as bpmn-js lays it. */
class RecordingLayout implements FlowRouteLayoutPort {
    readonly relays: RouteRelay[] = [];

    constructor(private readonly route: readonly RoutePoint[] | undefined) {}

    relaidRoute(relay: RouteRelay): readonly RoutePoint[] | undefined {
        this.relays.push(relay);
        if (!samePoints(relay.keptRoute, relay.baseRoute)) return this.route;
        return (relay.source.movedBy ? MOVED_SOURCE_ROUTE : MOVED_TARGET_ROUTE).map(point);
    }
}

const crossed = { base, ours: oursMovedSource, theirs: theirsMovedTarget };

const crlf = (text: string) => text.replace(/\n/g, "\r\n");

describe("mergeCrossingEditDerivingRoutes", () => {
    it("lays each crossed route and each side's move alone once, and merges the route as laid", () => {
        const layout = new RecordingLayout(MOVED_BOTH_ENDS_ROUTE.map(point));

        const merge = mergeCrossingEditDerivingRoutes(crossed, layout);

        expect(layout.relays.map(({ flowId, keptRoute }) => [flowId, keptRoute.length])).toEqual([
            ["Flow_1", 4],
            ["Flow_1", 2],
            ["Flow_1", 2],
        ]);
        expect(merge).toMatchObject({
            kind: "merged",
            routesNotDerived: [],
            routesDerived: ["Flow_1"],
        });
        expect(merge.kind === "merged" && merge.text).toContain('<di:waypoint x="250" y="60" />');
    });

    it("lays nothing where no route crossed", () => {
        const layout = new RecordingLayout(undefined);
        const renamed = base.replace(
            '<bpmn:task id="Task_C" />',
            '<bpmn:task id="Task_C" name="C" />',
        );

        const merge = mergeCrossingEditDerivingRoutes(
            { base, ours: oursMovedSource, theirs: renamed },
            layout,
        );

        expect(layout.relays).toEqual([]);
        expect(merge).toMatchObject({ kind: "merged", routesNotDerived: [] });
    });

    it("names a flow whose route the layout could not lay", () => {
        expect(
            mergeCrossingEditDerivingRoutes(crossed, new RecordingLayout(undefined)),
        ).toMatchObject({
            kind: "merged",
            routesNotDerived: ["Flow_1"],
        });
    });

    it("plans on LF sides and writes LF", () => {
        const layout = new RecordingLayout(MOVED_BOTH_ENDS_ROUTE.map(point));

        const merge = mergeCrossingEditDerivingRoutes(
            { base: crlf(base), ours: oursMovedSource, theirs: crlf(theirsMovedTarget) },
            layout,
        );

        expect(layout.relays).toHaveLength(3);
        expect(merge).toEqual(mergeCrossingEditDerivingRoutes(crossed, layout));
        expect(merge.kind === "merged" && merge.text).not.toContain("\r");
    });
});

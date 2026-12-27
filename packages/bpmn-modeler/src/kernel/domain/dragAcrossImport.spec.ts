import { describe, expect, it } from "vitest";

import {
    dragAcrossImport,
    elementsHeldByDrag,
    followShape,
    heldElementOf,
    holdsExistingElements,
    waypointGrabCarries,
    selectionSetAside,
} from "./dragAcrossImport";

describe("dragAcrossImport", () => {
    it.each<{ prefix: string; drag: string; decision: "carry" | "keep" | "end" }>([
        { prefix: "shape.move", drag: "a move, an external label's included", decision: "carry" },
        { prefix: "connect", drag: "a connection", decision: "carry" },
        { prefix: "resize", drag: "a resize", decision: "carry" },
        { prefix: "bendpoint.move", drag: "a bendpoint move or insert", decision: "carry" },
        { prefix: "connectionSegment.move", drag: "a segment move", decision: "carry" },
        { prefix: "spaceTool", drag: "a space tool drag", decision: "carry" },
        { prefix: "create", drag: "a create, paste and append included", decision: "carry" },
        {
            prefix: "global-connect",
            drag: "the connect tool waiting for a press",
            decision: "carry",
        },
        { prefix: "hand", drag: "the hand tool waiting for a press", decision: "keep" },
        { prefix: "hand.move", drag: "a pan", decision: "keep" },
        { prefix: "lasso", drag: "a lasso", decision: "keep" },
        { prefix: "lasso.selection", drag: "the lasso tool waiting", decision: "keep" },
        { prefix: "spaceTool.selection", drag: "the space tool waiting", decision: "keep" },
        { prefix: "plugin.drag", drag: "a drag no rule knows", decision: "end" },
    ])("decides $decision for $drag", ({ prefix, decision }) => {
        expect(dragAcrossImport(prefix).kind).toBe(decision);
    });

    it("names the carried drag, so its restart is the one for that drag", () => {
        expect(dragAcrossImport("connect")).toEqual({ kind: "carry", prefix: "connect" });
    });

    it("carries nothing an object inherits", () => {
        expect(dragAcrossImport("toString").kind).toBe("end");
    });
});

describe("holdsExistingElements", () => {
    it.each([
        { prefix: "shape.move", hasSource: false, holds: true },
        { prefix: "connect", hasSource: false, holds: true },
        { prefix: "resize", hasSource: false, holds: true },
        { prefix: "bendpoint.move", hasSource: false, holds: true },
        { prefix: "connectionSegment.move", hasSource: false, holds: true },
        { prefix: "spaceTool", hasSource: false, holds: true },
        { prefix: "create", hasSource: true, holds: true },
        { prefix: "create", hasSource: false, holds: false },
        { prefix: "global-connect", hasSource: false, holds: false },
        { prefix: "hand.move", hasSource: false, holds: false },
        { prefix: "lasso", hasSource: false, holds: false },
        { prefix: "spaceTool.selection", hasSource: false, holds: false },
        { prefix: "plugin.drag", hasSource: false, holds: true },
    ])("says $holds for $prefix with a source: $hasSource", ({ prefix, hasSource, holds }) => {
        expect(holdsExistingElements({ prefix, hasSource })).toBe(holds);
    });
});

describe("waypointGrabCarries", () => {
    it.each([
        { atPress: 3, live: 3, carries: true, peer: "moved no waypoint in or out" },
        { atPress: 3, live: 2, carries: false, peer: "removed a waypoint" },
        { atPress: 2, live: 6, carries: false, peer: "added waypoints" },
    ])("says $carries when the peer $peer", ({ atPress, live, carries }) => {
        expect(waypointGrabCarries(atPress, live)).toBe(carries);
    });
});

describe("followShape", () => {
    it("moves the point by the shape's offset", () => {
        expect(followShape({ x: 100, y: 50 }, { x: 80, y: 30 }, { x: 110, y: 10 })).toEqual({
            x: 130,
            y: 30,
        });
    });

    it("keeps the point where the shape stayed", () => {
        expect(followShape({ x: 100, y: 50 }, { x: 80, y: 30 }, { x: 80, y: 30 })).toEqual({
            x: 100,
            y: 50,
        });
    });

    it("reads a missing coordinate as zero", () => {
        expect(followShape({ x: 100, y: 50 }, {}, { x: 5, y: 7 })).toEqual({ x: 105, y: 57 });
    });
});

describe("heldElementOf", () => {
    const task = { id: "Task_1" };
    const flow = { id: "Flow_1" };

    it.each([
        { prefix: "shape.move", data: { shape: task }, held: task },
        { prefix: "connect", data: { context: { start: task } }, held: task },
        { prefix: "resize", data: { context: { shape: task } }, held: task },
        { prefix: "bendpoint.move", data: { context: { connection: flow } }, held: flow },
        { prefix: "connectionSegment.move", data: { context: { connection: flow } }, held: flow },
        { prefix: "create", data: { shape: flow, context: { source: task } }, held: task },
        { prefix: "create", data: { shape: flow, context: {} }, held: undefined },
        { prefix: "spaceTool", data: { shape: task }, held: undefined },
        { prefix: "global-connect", data: { shape: task }, held: undefined },
    ])("reads the $prefix drag's element where its tool keeps it", ({ prefix, data, held }) => {
        expect(heldElementOf(prefix, data)).toBe(held);
    });

    it.each([
        { name: "its shape", data: { shape: task }, held: task },
        { name: "its context's shape", data: { context: { shape: task } }, held: task },
        { name: "none", data: {}, held: undefined },
    ])("names $name for a drag no rule knows", ({ data, held }) => {
        expect(heldElementOf("label.move", data)).toBe(held);
    });
});

describe("elementsHeldByDrag", () => {
    const shape = { id: "Task_1" };
    const other = { id: "Task_2" };
    const connection = { id: "Flow_1" };

    it.each<{ prefix: string; drag: string; data: object; held: unknown[] | undefined }>([
        {
            prefix: "shape.move",
            drag: "a move: the grabbed shape and every shape it moves",
            data: { shape, context: { shapes: [shape, other] } },
            held: [shape, shape, other],
        },
        {
            prefix: "connect",
            drag: "a connection: its start",
            data: { context: { start: shape } },
            held: [shape],
        },
        {
            prefix: "resize",
            drag: "a resize: its shape",
            data: { context: { shape } },
            held: [shape],
        },
        {
            prefix: "bendpoint.move",
            drag: "a bendpoint move: its connection",
            data: { context: { connection } },
            held: [connection],
        },
        {
            prefix: "connectionSegment.move",
            drag: "a segment move: its connection",
            data: { context: { connection } },
            held: [connection],
        },
        {
            prefix: "shape.move",
            drag: "a move before it picked its shapes: the grabbed shape",
            data: { shape },
            held: [shape],
        },
        {
            prefix: "resize",
            drag: "a resize: its shape, not shapes another tool keeps",
            data: { context: { shape, shapes: [other] } },
            held: [shape],
        },
        ...["connect", "resize", "bendpoint.move", "connectionSegment.move"].map((prefix) => ({
            prefix,
            drag: `a ${prefix} drag before its context: nothing`,
            data: {},
            held: [],
        })),
        // diagram-js cancels a create on any `elements.changed` but its own drop.
        {
            prefix: "create",
            drag: "an append: unknown, any change cancels it",
            data: { context: { source: shape } },
            held: undefined,
        },
        {
            prefix: "create",
            drag: "a palette create: unknown, any change cancels it",
            data: { context: {} },
            held: undefined,
        },
        { prefix: "global-connect", drag: "a global connect: nothing", data: {}, held: [] },
        { prefix: "hand.move", drag: "a hand move: nothing", data: {}, held: [] },
        { prefix: "lasso", drag: "a lasso: nothing", data: {}, held: [] },
        {
            prefix: "spaceTool",
            drag: "a space tool drag: unknown, it picks its shapes on its first move",
            data: {},
            held: undefined,
        },
        {
            prefix: "custom.drag",
            drag: "a drag no rule knows: unknown",
            data: { shape },
            held: undefined,
        },
    ])("$drag", ({ prefix, data, held }) => {
        expect(elementsHeldByDrag(prefix, data)).toEqual(held);
    });
});

describe("selectionSetAside", () => {
    const previousSelection = [{ id: "Task_1" }];

    it.each([
        {
            drag: "past its threshold",
            active: true,
            payload: { previousSelection },
            aside: previousSelection,
        },
        { drag: "before its threshold", active: false, payload: {}, aside: undefined },
        {
            drag: "that keeps the selection, as the lasso",
            active: true,
            payload: {},
            aside: undefined,
        },
    ])("of a drag $drag", ({ active, payload, aside }) => {
        expect(selectionSetAside({ active, payload })).toEqual(aside);
    });
});

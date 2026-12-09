import { describe, expect, it } from "vitest";

import { dragAcrossImport, grabFitsWaypoints, holdsExistingElements } from "./dragAcrossImport";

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

describe("grabFitsWaypoints", () => {
    it.each([
        { index: 0, waypoints: 2, fits: true },
        { index: 1, waypoints: 2, fits: true },
        { index: 2, waypoints: 2, fits: false },
        { index: 3, waypoints: 2, fits: false },
    ])("says $fits for waypoint $index of $waypoints", ({ index, waypoints, fits }) => {
        expect(grabFitsWaypoints(index, waypoints)).toBe(fits);
    });
});

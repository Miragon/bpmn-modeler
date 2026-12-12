import type { ShapeBounds } from "./bpmnTextFacts";

/**
 * How a drop held across the peer's change landed. A drag carried across the
 * import goes on from its start point (docs/adr/editing-across-reimport.md),
 * so the whole delta lands; a drag restarted midway lands only a part
 * (`partial`). `overshot` went further than dragged, `reversed` the other way.
 * Every outcome but `asDragged` is a lost edit.
 */
export type DragDelta = "asDragged" | "partial" | "overshot" | "reversed" | "notMoved" | "offAxis";

/** bpmn-js snaps a moved shape to this grid. */
const GRID_STEP = 10;

export function judgeDragDelta({
    before,
    after,
    delta: expected,
    scale,
}: {
    readonly before: ShapeBounds;
    readonly after: ShapeBounds | null;
    /** In diagram units. */
    readonly delta: { readonly dx: number; readonly dy: number };
    /** The canvas's zoom: one pixel of the pointer is `1 / scale` units. */
    readonly scale: number;
}): DragDelta {
    if (after === null) return "notMoved";
    const tolerance = GRID_STEP + Math.ceil(1 / scale);
    const moved = { dx: after.x - before.x, dy: after.y - before.y };
    const near = (actual: number, wanted: number) => Math.abs(actual - wanted) <= tolerance;
    if (near(moved.dx, expected.dx) && near(moved.dy, expected.dy)) return "asDragged";
    if (near(moved.dx, 0) && near(moved.dy, 0)) return "notMoved";
    const alongX = expected.dx !== 0;
    const alongY = expected.dy !== 0;
    if ((!alongX && !near(moved.dx, 0)) || (!alongY && !near(moved.dy, 0))) return "offAxis";
    const share =
        (moved.dx * expected.dx + moved.dy * expected.dy) /
        (expected.dx * expected.dx + expected.dy * expected.dy);
    if (share <= 0) return "reversed";
    return share < 1 ? "partial" : "overshot";
}

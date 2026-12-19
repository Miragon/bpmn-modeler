/** The zoom levels the buttons and keys step through; the wheel keeps diagram-js's own. */
const STEPS = [0.22, 0.3, 0.41, 0.55, 0.74, 1, 1.35, 1.82, 2.46, 3.31] as const;

export const ZOOM_LIMITS = { min: 0.2, max: 4 } as const;

export type ZoomDirection = 1 | -1;

/**
 * The next zoom level one step in `direction`: from the full step nearest to `current`, so a
 * step after a fit lands on the grid. The limits are no steps: from above the last step a step
 * down lands on it, and no step leaves the limits.
 */
export function nextZoom(current: number, direction: ZoomDirection): number {
    const last = STEPS[STEPS.length - 1];
    if (direction === -1 && current > last) {
        return last;
    }
    const nearest = STEPS.reduce(
        (best, step, index) =>
            Math.abs(step - current) < Math.abs(STEPS[best] - current) ? index : best,
        0,
    );
    const next = STEPS[nearest + direction];
    if (next === undefined) {
        return direction === 1 ? ZOOM_LIMITS.max : ZOOM_LIMITS.min;
    }
    return next;
}

export function canZoomOut(current: number): boolean {
    return current > ZOOM_LIMITS.min;
}

export function canZoomIn(current: number): boolean {
    return current < ZOOM_LIMITS.max;
}

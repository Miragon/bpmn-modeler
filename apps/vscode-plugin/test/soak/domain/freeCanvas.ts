export interface ScreenBox {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
}

/** What covers the canvas, as our page shows it; `null` when it does not show. */
export interface CanvasCover {
    readonly palette: ScreenBox | null;
    readonly readOnlyBanner: ScreenBox | null;
}

const MARGIN = 10;
/** The bottom row of islands (lint, simulate, zoom) covers about this much. */
const BOTTOM_CONTROLS = 90;

/** The part of the canvas a press reaches: right of the palette, below the read-only banner. */
export function freeCanvas(
    container: ScreenBox,
    { palette, readOnlyBanner }: CanvasCover,
): ScreenBox {
    return {
        left: Math.max(container.left, palette?.right ?? container.left) + MARGIN,
        top: Math.max(container.top, readOnlyBanner?.bottom ?? container.top) + MARGIN,
        right: container.right - MARGIN,
        bottom: container.bottom - BOTTOM_CONTROLS,
    };
}

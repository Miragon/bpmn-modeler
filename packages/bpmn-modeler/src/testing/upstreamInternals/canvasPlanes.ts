/** One root diagram-js draws and the layer that holds its graphics. */
export interface CanvasPlane<E> {
    readonly rootElement: E;
    readonly layer: SVGElement;
}

export interface PlaneCanvas<E> {
    readonly _planes: readonly CanvasPlane<E>[];
}

/**
 * diagram-js keeps each root's layer private; an inactive root's layer is out
 * of the DOM, so only this list reaches the graphics drawn on it.
 */
export function planesOf<E>(canvas: PlaneCanvas<E>): readonly CanvasPlane<E>[] {
    const planes: unknown = canvas._planes;
    if (!Array.isArray(planes)) throw new Error("diagram-js no longer keeps _planes");
    return canvas._planes;
}

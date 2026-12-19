import type { Disposer } from "@miragon/bpmn-modeler-types";

export type CanvasCornerAnchor = "bottom-left" | "bottom-right";

export interface CanvasCornerOptions {
    corner: CanvasCornerAnchor;
    label: string;
}

/**
 * A corner of the canvas that holds islands side by side, styled by `island.css`. It is built
 * unattached, so features can add to it while the canvas is still being set up, and placed once
 * the canvas's own chrome is there.
 */
export class CanvasCorner {
    readonly element: HTMLElement;

    private readonly orderOf = new WeakMap<Element, number>();

    private constructor({ corner, label }: CanvasCornerOptions) {
        this.element = document.createElement("div");
        this.element.className = "modeler-canvas-corner";
        this.element.dataset.corner = corner;
        this.element.setAttribute("role", "group");
        this.element.setAttribute("aria-label", label);
    }

    static create(options: CanvasCornerOptions): CanvasCorner {
        return new CanvasCorner(options);
    }

    /** Places `element` among the others by `order`, lowest first. */
    add(element: HTMLElement, order: number): Disposer {
        this.orderOf.set(element, order);
        const next = [...this.element.children].find(
            (child) => (this.orderOf.get(child) ?? Infinity) > order,
        );
        this.element.insertBefore(element, next ?? null);
        return () => element.remove();
    }

    attach(parent: HTMLElement, before: Element | null = null): void {
        parent.insertBefore(this.element, before);
    }

    dispose(): void {
        this.element.remove();
    }
}

import type Canvas from "diagram-js/lib/core/Canvas";
import { userEvent } from "vitest/browser";

import type { SurfaceServices } from "./surfaceServices";

const DRAG_STEPS = 10;

export interface PagePoint {
    readonly x: number;
    readonly y: number;
}

export function requireElement<T extends Element>(selector: string): T {
    const element = document.querySelector<T>(selector);
    if (!element) throw new Error(`Nothing on the page matches ${selector}`);
    return element;
}

function canvasContainer(): HTMLElement {
    return requireElement("#js-canvas .djs-container");
}

/** The SVG group bpmn-js draws an element into; a label has the id `<elementId>_label`. */
function elementGraphics(elementId: string): SVGGElement {
    return requireElement(`#js-canvas .djs-element[data-element-id="${elementId}"]`);
}

/** The text drawn for the element's label, not the label editor's content. */
export function labelText(elementId: string): string {
    return elementGraphics(elementId).querySelector("text.djs-label")?.textContent ?? "";
}

/**
 * Drags an element by `dx`/`dy` screen pixels with real mouse events, so the
 * move runs through diagram-js's dragging and snapping as a person's would.
 * Moves are relative to the canvas, which stays the hit target while the drag
 * preview covers the element.
 */
export async function dragElement(
    elementId: string,
    { dx, dy }: { dx: number; dy: number },
): Promise<void> {
    const container = canvasContainer();
    const containerBox = container.getBoundingClientRect();
    const elementBox = elementGraphics(elementId).getBoundingClientRect();
    const start = {
        x: elementBox.left - containerBox.left + elementBox.width / 2,
        y: elementBox.top - containerBox.top + elementBox.height / 2,
    };
    const moves = Array.from({ length: DRAG_STEPS }, (_, index) => {
        const progress = (index + 1) / DRAG_STEPS;
        return {
            target: container,
            coords: { x: start.x + dx * progress, y: start.y + dy * progress },
        };
    });
    await userEvent.pointer([
        { target: container, coords: start, keys: "[MouseLeft>]" },
        ...moves,
        { keys: "[/MouseLeft]" },
    ]);
}

/**
 * The real mouse, one step per call, at page coordinates, so a peer's write
 * can land between two steps of a held gesture. The pointer may leave the
 * canvas, which {@link dragElement} cannot.
 */
export const pointer = {
    press: (at: PagePoint) => userEvent.pointer([{ coords: at, keys: "[MouseLeft>]" }]),
    moveTo: (to: PagePoint) => userEvent.pointer([{ coords: to }]),
    release: (at: PagePoint) => userEvent.pointer([{ coords: at, keys: "[/MouseLeft]" }]),
    click: (at: PagePoint) => userEvent.pointer([{ coords: at, keys: "[MouseLeft]" }]),
};

export function pointBetween(from: PagePoint, to: PagePoint, progress: number): PagePoint {
    return { x: from.x + (to.x - from.x) * progress, y: from.y + (to.y - from.y) * progress };
}

/** Moves the pressed or free pointer from `from` to `to` in `steps` equal steps. */
export async function movePointerInSteps(
    from: PagePoint,
    to: PagePoint,
    steps: number,
): Promise<void> {
    for (let step = 1; step <= steps; step++) {
        await pointer.moveTo(pointBetween(from, to, step / steps));
    }
}

export function centerOfBox(element: Element): PagePoint {
    const box = element.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

/** Where a point in diagram coordinates is on the page, with the canvas's current scroll and zoom. */
export function pagePoint(surface: SurfaceServices, diagramPoint: PagePoint): PagePoint {
    const canvas = surface.get<Canvas>("canvas");
    const viewbox = canvas.viewbox();
    const container = canvas.getContainer().getBoundingClientRect();
    return {
        x: container.left + (diagramPoint.x - viewbox.x) * viewbox.scale,
        y: container.top + (diagramPoint.y - viewbox.y) * viewbox.scale,
    };
}

export async function selectElement(elementId: string): Promise<void> {
    await userEvent.click(elementGraphics(elementId));
}

/** Clicks an empty spot of the canvas, which focuses it for diagram-js's keyboard bindings. */
export async function focusCanvasByClick(): Promise<void> {
    await userEvent.click(canvasContainer(), { position: { x: 700, y: 520 } });
}

/** Presses a shortcut with Control, which diagram-js's `isCmd` accepts on every platform. */
export async function pressWithControl(key: string): Promise<void> {
    await userEvent.keyboard(`{Control>}${key}{/Control}`);
}

/**
 * Opens the label editor with a double click and types `text` over the
 * label; the editor stays open until {@link completeLabelEditing}.
 */
export async function typeIntoLabelEditor(elementId: string, text: string): Promise<void> {
    await userEvent.dblClick(elementGraphics(elementId));
    await userEvent.fill(requireElement(".djs-direct-editing-content"), text);
}

export async function completeLabelEditing(): Promise<void> {
    await userEvent.keyboard("{Enter}");
}

export function labelEditorIsOpen(): boolean {
    const parent = document.querySelector<HTMLElement>(".djs-direct-editing-parent");
    return parent !== null && parent.style.display !== "none";
}

/**
 * Types into the properties panel field `bio-properties-panel-<fieldId>` of
 * the selected element, one key at a time, and leaves the panel's input
 * debounce running. Opens the field's group first when it is collapsed.
 */
export async function typeIntoPropertiesField(fieldId: string, text: string): Promise<void> {
    const field = requireElement<HTMLInputElement | HTMLTextAreaElement>(
        `#js-properties-panel-mount #bio-properties-panel-${fieldId}`,
    );
    await openGroupOf(field);
    await userEvent.clear(field);
    await userEvent.type(field, text);
}

/** Opens the properties panel group of `field` when it is collapsed. */
export async function openGroupOf(field: Element): Promise<void> {
    const groupHeader = field
        .closest(".bio-properties-panel-group")
        ?.querySelector(".bio-properties-panel-group-header");
    if (groupHeader && !groupHeader.classList.contains("open")) {
        await userEvent.click(groupHeader);
    }
}

import { userEvent } from "vitest/browser";

const DRAG_STEPS = 10;

function requireElement<T extends Element>(selector: string): T {
    const element = document.querySelector<T>(selector);
    if (!element) throw new Error(`Nothing on the page matches ${selector}`);
    return element;
}

function canvasContainer(): HTMLElement {
    return requireElement("#js-canvas .djs-container");
}

/** The SVG group bpmn-js draws an element into; a label has the id `<elementId>_label`. */
export function elementGraphics(elementId: string): SVGGElement {
    return requireElement(`#js-canvas .djs-element[data-element-id="${elementId}"]`);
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

export async function selectElement(elementId: string): Promise<void> {
    await userEvent.click(elementGraphics(elementId));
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
    const groupHeader = field
        .closest(".bio-properties-panel-group")
        ?.querySelector(".bio-properties-panel-group-header");
    if (groupHeader && !groupHeader.classList.contains("open")) {
        await userEvent.click(groupHeader);
    }
    await userEvent.clear(field);
    await userEvent.type(field, text);
}

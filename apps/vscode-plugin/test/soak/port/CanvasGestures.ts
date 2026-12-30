import type { PanelListItemField } from "../domain/panelListItem";

/**
 * What a user does in our editor: pointer and keys on the canvas, and opening
 * or closing the editor. Distances are in diagram units, as the room's text
 * has them, whatever the canvas's zoom.
 */
export interface CanvasGestures {
    /** Closes every editor, dropping unsaved changes. */
    closeEditors(): Promise<void>;
    /** Opens the room's model in our editor and waits until the canvas shows its shapes. */
    openModel(): Promise<void>;
    /**
     * Zooms and scrolls the canvas until every element is shown at a zoom a
     * press can hit, clear of the read-only banner and with room below it for a
     * drag; fails when it cannot.
     */
    reveal(elementIds: readonly string[]): Promise<void>;
    /** Pointer down on the element, off its centre where a badge or the label can sit. */
    pressOn(elementId: string): Promise<void>;
    /** Moves a pressed pointer by the distance in `steps` moves. */
    moveBy(dx: number, dy: number, steps: number): Promise<void>;
    release(): Promise<void>;
    /** A whole drag of the element; whether it took effect before the release. */
    drag(elementId: string, dx: number, dy: number): Promise<{ made: boolean }>;
    clickElement(elementId: string): Promise<void>;
    /** Selects exactly these elements: a click on the first, a Shift+click on each other. */
    selectElements(elementIds: readonly string[]): Promise<void>;
    doubleClickElement(elementId: string): Promise<void>;
    clickEmptyCanvas(): Promise<void>;
    /** Opens the properties panel's Name field of the selected element and focuses it. */
    focusPanelName(): Promise<void>;
    /** Opens the field's group and list item in the properties panel of the selected element and focuses it. */
    focusPanelListItemField(field: PanelListItemField): Promise<void>;
    type(text: string): Promise<void>;
    press(key: string): Promise<void>;
}

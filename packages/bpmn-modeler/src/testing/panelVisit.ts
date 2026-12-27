import { expect } from "vitest";
import { userEvent } from "vitest/browser";

import { afterPaint } from "./surfaceMount";

interface VisitedModeler {
    getService<T>(name: string): T;
    exportDiagram(): Promise<string>;
}

interface EventBus {
    on(event: string, listener: (event: { command: string }) => void): void;
    off(event: string, listener: (event: { command: string }) => void): void;
}

export interface PanelVisit {
    /** Every field that had the focus, as `<element>/<entry>`. */
    readonly visited: readonly string[];
    /** The fields whose visit ran a command or changed the exported text. */
    readonly changed: readonly string[];
}

const CLOSED_HEADERS =
    ".bio-properties-panel-group-header:not(.open), " +
    ".bio-properties-panel-collapsible-entry-header:not(.open)";
const POPUP = ".bio-properties-panel-popup";
const CONTROLS = "input, textarea, select, .cm-content"
    .split(", ")
    .map((control) => `[data-entry-id] ${control}`)
    .join(", ");

/** Opens every group and list item the panel draws for the selected element. */
export async function openEveryGroup(panel: HTMLElement): Promise<void> {
    // A list item's own header is drawn once its group is open.
    for (let depth = 0; depth < 5; depth++) {
        const closed = panel.querySelectorAll<HTMLElement>(CLOSED_HEADERS);
        if (closed.length === 0) {
            return;
        }
        closed.forEach((header) => header.click());
        await afterPaint();
    }
}

/** Replaces the text of an entry in its pop-up editor, closes the pop-up and leaves the field. */
export async function editInPopup(
    panel: HTMLElement,
    entryId: string,
    keys: string,
): Promise<void> {
    const entry = panel.querySelector<HTMLElement>(`[data-entry-id="${entryId}"]`)!;
    entry.querySelector<HTMLElement>(".bio-properties-panel-open-feel-popup")!.click();
    const editor = () => document.querySelector<HTMLTextAreaElement>(`${POPUP} textarea`);
    await expect.poll(() => document.activeElement === editor()).toBe(true);
    editor()!.select();
    await userEvent.keyboard(`${keys}{Escape}`);
    await expect.poll(() => entry.contains(document.activeElement)).toBe(true);
    (document.activeElement as HTMLElement).blur();
    await afterPaint();
}

/** Gives every field the panel draws for `elementIds` the focus and takes it away again, without an edit. */
export async function visitEveryField(
    modeler: VisitedModeler,
    panel: HTMLElement,
    elementIds: readonly string[],
): Promise<PanelVisit> {
    const eventBus = modeler.getService<EventBus>("eventBus");
    const commands: string[] = [];
    const record = ({ command }: { command: string }) => commands.push(command);
    const visited: string[] = [];
    const changed: string[] = [];
    eventBus.on("commandStack.execute", record);
    for (const elementId of elementIds) {
        const element = modeler
            .getService<{ get(id: string): unknown }>("elementRegistry")
            .get(elementId);
        modeler.getService<{ select(element: unknown): void }>("selection").select(element);
        await afterPaint();
        await openEveryGroup(panel);
        for (const control of panel.querySelectorAll<HTMLElement>(CONTROLS)) {
            const field = `${elementId}/${control.closest<HTMLElement>("[data-entry-id]")!.dataset.entryId}`;
            const before = await modeler.exportDiagram();
            commands.length = 0;
            control.focus();
            if (document.activeElement !== control) {
                continue;
            }
            await afterPaint();
            control.blur();
            await afterPaint();
            visited.push(field);
            if (commands.length > 0 || (await modeler.exportDiagram()) !== before) {
                changed.push(field);
            }
        }
    }
    eventBus.off("commandStack.execute", record);
    return { visited, changed };
}

import { freeCanvas } from "../../domain/freeCanvas";
import type { PanelListItemField } from "../../domain/panelListItem";
import type { CanvasGestures } from "../../port/CanvasGestures";
import type { VsCodeSession } from "../../../smoke/vscodeSession";
import { parsedUri } from "../../../smoke/support/vscodeDriver";
import {
    canvasScaleInPage,
    emptyCanvasPointInPage,
    isDragUnderWayInPage,
    PANEL_NAME_FIELD_ID,
    revealLayoutInPage,
    shapeCountInPage,
} from "./canvasPage";

const OPEN_TIMEOUT_MS = 60_000;
/** Zoomed out further, a task's hit box is a few pixels and a lint badge covers it. */
const LEAST_PRESSABLE_SCALE = 0.7;
const MOST_PRESSABLE_SCALE = 1.25;
/** Below the revealed elements, for a drag down. */
const DRAG_ROOM_UNITS = 70;
const MAX_ZOOM_STEPS = 12;
const MAX_PAN_DRAGS = 30;
const delay = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** Real pointer and keyboard input on our page inside VS Code, through Playwright. */
export class PlaywrightCanvasGestures implements CanvasGestures {
    private pointer = { x: 0, y: 0 };
    /** The zoom at the last press, which turns diagram units into pixels. */
    private scale = 1;

    constructor(
        private readonly session: VsCodeSession,
        private readonly modelUri: string,
        private readonly afterOpen: () => Promise<void>,
    ) {}

    async closeEditors(): Promise<void> {
        await this.session.page.mouse.move(0, 0);
        await this.session.revertAndCloseAllEditors();
    }

    async openModel(): Promise<void> {
        await this.session.executeCommand(
            "vscode.openWith",
            parsedUri(this.modelUri),
            "bpmn-modeler.bpmn",
        );
        const deadline = Date.now() + OPEN_TIMEOUT_MS;
        while (Date.now() < deadline) {
            const shapes = await this.session
                .webview()
                .locator("body")
                .evaluate(shapeCountInPage, undefined, { timeout: 1_000 })
                .catch(() => 0);
            if (shapes >= 3) {
                await this.afterOpen();
                return;
            }
            await delay(200);
        }
        throw new Error(`${this.modelUri} never rendered in our editor`);
    }

    /**
     * Zooms with our view island's buttons and pans by dragging empty canvas:
     * VS Code's webview takes Ctrl+wheel for itself.
     */
    async reveal(elementIds: readonly string[]): Promise<void> {
        for (let step = 0, unchanged = 0, previous = Number.NaN; step < MAX_ZOOM_STEPS; step++) {
            const scale = await this.canvasScale();
            if (scale >= LEAST_PRESSABLE_SCALE && scale <= MOST_PRESSABLE_SCALE) break;
            unchanged = scale === previous ? unchanged + 1 : 0;
            if (unchanged >= 3)
                throw new Error(`the zoom buttons do not move the canvas off ${scale.toFixed(2)}`);
            previous = scale;
            await this.session
                .webview()
                .locator(
                    scale < LEAST_PRESSABLE_SCALE
                        ? ".view-island .zoom-in"
                        : ".view-island .zoom-out",
                )
                .click({ timeout: 5_000 });
            await delay(100);
        }
        this.scale = await this.canvasScale();
        for (let step = 0; step < MAX_PAN_DRAGS; step++) {
            const { elements, container, cover } = await this.revealLayout(elementIds);
            if (!elements || !container) {
                throw new Error(`no hit box for one of ${elementIds.join(", ")}`);
            }
            const free = freeCanvas(container, cover);
            const needed = { ...elements, bottom: elements.bottom + DRAG_ROOM_UNITS * this.scale };
            if (
                needed.left >= free.left &&
                needed.top >= free.top &&
                needed.right <= free.right &&
                needed.bottom <= free.bottom
            ) {
                return;
            }
            const reach = { x: (free.right - free.left) / 2, y: (free.bottom - free.top) / 2 };
            const dx = clamp(free.left + 20 - needed.left, -reach.x, reach.x);
            const dy = clamp(free.top + 20 - needed.top, -reach.y, reach.y);
            const start = await this.session
                .webview()
                .locator("body")
                .evaluate(emptyCanvasPointInPage, { free, dx, dy }, { timeout: 5_000 });
            if (!start) throw new Error("no empty canvas to pan the diagram by");
            // The layout is in the webview frame's coordinates, the mouse in the window's.
            const containerBox = await this.session
                .webview()
                .locator(".djs-container")
                .first()
                .boundingBox();
            if (!containerBox) throw new Error("our page shows no canvas");
            const from = {
                x: start.x + containerBox.x - container.left,
                y: start.y + containerBox.y - container.top,
            };
            const { mouse } = this.session.page;
            await mouse.move(from.x, from.y);
            await mouse.down();
            for (let move = 1; move <= 5; move++) {
                await mouse.move(from.x + (dx * move) / 5, from.y + (dy * move) / 5);
            }
            await mouse.up();
            await delay(50);
        }
        throw new Error(
            `${elementIds.join(", ")} do not fit the canvas at zoom ${this.scale.toFixed(2)}`,
        );
    }

    async pressOn(elementId: string): Promise<void> {
        this.scale = await this.canvasScale();
        // Off the centre: a lint badge or the label can sit there.
        this.pointer = await this.pointOn(elementId, 0.25, 0.8);
        await this.session.page.mouse.move(this.pointer.x, this.pointer.y);
        await this.session.page.mouse.down();
    }

    async moveBy(dxUnits: number, dyUnits: number, steps: number): Promise<void> {
        const [dx, dy] = [dxUnits * this.scale, dyUnits * this.scale];
        const from = this.pointer;
        for (let step = 1; step <= steps; step++) {
            await this.session.page.mouse.move(
                from.x + (dx * step) / steps,
                from.y + (dy * step) / steps,
            );
        }
        this.pointer = { x: from.x + dx, y: from.y + dy };
    }

    async release(): Promise<void> {
        await this.session.page.mouse.up();
    }

    async drag(elementId: string, dx: number, dy: number): Promise<{ made: boolean }> {
        await this.pressOn(elementId);
        await this.moveBy(dx, dy, 10);
        const made = await this.session
            .webview()
            .locator("body")
            .evaluate(isDragUnderWayInPage, undefined, { timeout: 2_000 })
            .catch(() => false);
        await this.release();
        return { made };
    }

    async clickElement(elementId: string): Promise<void> {
        const { x, y } = await this.pointOn(elementId, 0.5, 0.5);
        await this.session.page.mouse.click(x, y);
    }

    async selectElements([first, ...others]: readonly string[]): Promise<void> {
        await this.clickElement(first);
        await this.session.page.keyboard.down("Shift");
        try {
            for (const elementId of others) await this.clickElement(elementId);
        } finally {
            await this.session.page.keyboard.up("Shift");
        }
    }

    async doubleClickElement(elementId: string): Promise<void> {
        const { x, y } = await this.pointOn(elementId, 0.5, 0.5);
        await this.session.page.mouse.dblclick(x, y);
        await delay(150);
    }

    async clickEmptyCanvas(): Promise<void> {
        const box = await this.session.webview().locator(".djs-container").first().boundingBox();
        if (!box) throw new Error("our page shows no canvas");
        await this.session.page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.85);
        await delay(200);
    }

    async focusPanelName(): Promise<void> {
        const page = this.session.webview();
        const field = page.locator(`#${PANEL_NAME_FIELD_ID}`);
        if (!(await field.isVisible().catch(() => false))) {
            // The Name field sits in the first group, General, which may be collapsed.
            await page.locator(".bio-properties-panel-group-header").first().click();
            await delay(300);
        }
        const box = await field.boundingBox();
        if (!box) throw new Error("the properties panel shows no Name field");
        await this.session.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        // The field takes keys only once the click's focus settled; earlier keys reach the canvas.
        await delay(250);
    }

    async focusPanelListItemField(field: PanelListItemField): Promise<void> {
        const page = this.session.webview();
        const input = page.locator(`[id="${field.fieldId}"]`);
        if (!(await input.isVisible().catch(() => false))) {
            const entry = `.bio-properties-panel-collapsible-entry[data-entry-id="${field.listItemId}"]`;
            const group = page
                .locator(".bio-properties-panel-group")
                .filter({ has: page.locator(entry) });
            const groupHeader = group.locator(".bio-properties-panel-group-header").first();
            if (
                !(await groupHeader.evaluate(
                    (header) => header.classList.contains("open"),
                    undefined,
                    { timeout: 5_000 },
                ))
            ) {
                // The title: the header's add button would create another list item.
                await groupHeader
                    .locator(".bio-properties-panel-group-header-title")
                    .click({ timeout: 5_000 });
                await delay(300);
            }
            const item = page.locator(entry);
            if (
                !(await item.evaluate((element) => element.classList.contains("open"), undefined, {
                    timeout: 5_000,
                }))
            ) {
                // The title: the header's delete button would remove the list item.
                await item
                    .locator(".bio-properties-panel-collapsible-entry-header-title")
                    .first()
                    .click({ timeout: 5_000 });
                await delay(300);
            }
        }
        await input.click({ timeout: 5_000 });
        // As for the Name field: earlier keys reach the canvas.
        await delay(250);
    }

    async type(text: string): Promise<void> {
        await this.session.page.keyboard.type(text, { delay: 15 });
    }

    async press(key: string): Promise<void> {
        await this.session.page.keyboard.press(key);
    }

    private canvasScale(): Promise<number> {
        return this.session
            .webview()
            .locator("body")
            .evaluate(canvasScaleInPage, undefined, { timeout: 5_000 });
    }

    private revealLayout(elementIds: readonly string[]) {
        return this.session
            .webview()
            .locator("body")
            .evaluate(revealLayoutInPage, elementIds, { timeout: 5_000 });
    }

    /**
     * A point at the given fraction of the element's hit box, checked to reach
     * the element: a press on what covers it, a panned-away canvas or the palette
     * would pan or do nothing, and the try would read as a lost edit or a wedge.
     */
    private async pointOn(elementId: string, fractionX: number, fractionY: number) {
        const hit = this.session
            .webview()
            .locator(`.djs-element[data-element-id="${elementId}"] > .djs-hit`)
            .first();
        const box = await hit.boundingBox({ timeout: 5_000 });
        if (!box) throw new Error(`no hit box for ${elementId}`);
        const owner = await hit.evaluate(
            (element, [fx, fy]) => {
                const rect = element.getBoundingClientRect();
                const top = document.elementFromPoint(
                    rect.left + rect.width * fx,
                    rect.top + rect.height * fy,
                );
                const shape = top?.closest(".djs-element");
                if (shape) return shape.getAttribute("data-element-id");
                return top
                    ? `${top.tagName.toLowerCase()}.${String(top.getAttribute("class") ?? "")}`
                    : "nothing";
            },
            [fractionX, fractionY] as const,
        );
        if (owner !== elementId)
            throw new Error(`the press point on ${elementId} reaches ${owner}`);
        return { x: box.x + box.width * fractionX, y: box.y + box.height * fractionY };
    }
}

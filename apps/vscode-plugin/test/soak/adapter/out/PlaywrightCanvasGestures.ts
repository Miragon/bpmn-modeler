import type { CanvasGestures } from "../../port/CanvasGestures";
import type { VsCodeSession } from "../../../smoke/vscodeSession";
import { parsedUri } from "../../../smoke/support/vscodeDriver";

/* global document, HTMLElement */

const OPEN_TIMEOUT_MS = 60_000;
const delay = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Real pointer and keyboard input on our page inside VS Code, through Playwright. */
export class PlaywrightCanvasGestures implements CanvasGestures {
    private pointer = { x: 0, y: 0 };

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
        await this.session.executeCommand("vscode.openWith", parsedUri(this.modelUri), "bpmn-modeler.bpmn");
        const deadline = Date.now() + OPEN_TIMEOUT_MS;
        while (Date.now() < deadline) {
            const shapes = await this.session
                .webview()
                .locator("body")
                .evaluate(() => document.querySelectorAll(".djs-container .djs-element.djs-shape").length, undefined, {
                    timeout: 1_000,
                })
                .catch(() => 0);
            if (shapes >= 3) {
                await this.afterOpen();
                return;
            }
            await delay(200);
        }
        throw new Error(`${this.modelUri} never rendered in our editor`);
    }

    async pressOn(elementId: string): Promise<void> {
        // Off the centre: a lint badge or the label can sit there.
        this.pointer = await this.pointOn(elementId, 0.25, 0.8);
        await this.session.page.mouse.move(this.pointer.x, this.pointer.y);
        await this.session.page.mouse.down();
    }

    async moveBy(dx: number, dy: number, steps: number): Promise<void> {
        const from = this.pointer;
        for (let step = 1; step <= steps; step++) {
            await this.session.page.mouse.move(from.x + (dx * step) / steps, from.y + (dy * step) / steps);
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
            .evaluate(
                () =>
                    document.querySelector(".djs-drag-group, .djs-dragging") !== null ||
                    [...document.body.classList].some((name) => name.startsWith("djs-cursor")),
                undefined,
                { timeout: 2_000 },
            )
            .catch(() => false);
        await this.release();
        return { made };
    }

    async clickElement(elementId: string): Promise<void> {
        const { x, y } = await this.pointOn(elementId, 0.5, 0.5);
        await this.session.page.mouse.click(x, y);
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
        const field = page.locator("#bio-properties-panel-name");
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

    async type(text: string): Promise<void> {
        await this.session.page.keyboard.type(text, { delay: 15 });
    }

    async press(key: string): Promise<void> {
        await this.session.page.keyboard.press(key);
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
                const top = document.elementFromPoint(rect.left + rect.width * fx, rect.top + rect.height * fy);
                const shape = top?.closest(".djs-element");
                if (shape) return shape.getAttribute("data-element-id");
                return top ? `${top.tagName.toLowerCase()}.${String(top.getAttribute("class") ?? "")}` : "nothing";
            },
            [fractionX, fractionY] as const,
        );
        if (owner !== elementId) throw new Error(`the press point on ${elementId} reaches ${owner}`);
        return { x: box.x + box.width * fractionX, y: box.y + box.height * fractionY };
    }
}

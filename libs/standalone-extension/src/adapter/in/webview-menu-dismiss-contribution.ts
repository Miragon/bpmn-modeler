import type { FrontendApplicationContribution } from "@theia/core/lib/browser";
import { injectable } from "@theia/core/shared/inversify";

/**
 * Closes open menus when the user clicks into a webview. Theia reports such a click as a
 * `mousedown` on the document, while the menus of its Lumino version listen for `pointerdown`.
 */
@injectable()
export class WebviewMenuDismissContribution implements FrontendApplicationContribution {
    onStart(): void {
        document.addEventListener("mousedown", this.onMouseDown);
    }

    onStop(): void {
        document.removeEventListener("mousedown", this.onMouseDown);
    }

    private readonly onMouseDown = (event: MouseEvent): void => {
        // Only a dispatched event targets the document; a real click targets an element.
        if (event.target !== document) {
            return;
        }
        const { clientX, clientY, button, buttons } = event;
        document.dispatchEvent(
            new PointerEvent("pointerdown", { clientX, clientY, button, buttons }),
        );
    };
}

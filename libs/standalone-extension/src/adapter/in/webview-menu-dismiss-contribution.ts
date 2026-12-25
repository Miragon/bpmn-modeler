import type { FrontendApplicationContribution } from "@theia/core/lib/browser";
import { SecondaryWindowService } from "@theia/core/lib/browser/window/secondary-window-service";
import { inject, injectable } from "@theia/core/shared/inversify";

/**
 * Closes open menus when the user clicks into a webview. Theia reports such a click as a
 * `mousedown` on the main window's document, even from a secondary window, while the menus
 * of its Lumino version listen for `pointerdown` on the document they are shown in.
 */
@injectable()
export class WebviewMenuDismissContribution implements FrontendApplicationContribution {
    constructor(
        @inject(SecondaryWindowService)
        private readonly secondaryWindows: SecondaryWindowService,
    ) {}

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
        for (const { document: shown } of [window, ...this.secondaryWindows.getWindows()]) {
            shown.dispatchEvent(
                new PointerEvent("pointerdown", { clientX, clientY, button, buttons }),
            );
        }
    };
}

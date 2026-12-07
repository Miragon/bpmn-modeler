// live-binding.ts:45 in Miragon/design-iq apps/vscode.
export const DESIGN_IQ_SAVE_DEBOUNCE_MS = 300;

/**
 * When designIQ's VS Code binding saves a live document (`keepClean`,
 * live-binding.ts:217-226): 300 ms after the document's last change, pushed
 * or pulled, and only while it is dirty. It takes the Live Host as having
 * confirmed every change, the binding's `confirmed()` gate.
 */
export class DesignIqSavePolicy {
    private timer: ReturnType<typeof setTimeout> | undefined;

    constructor(
        private readonly document: { readonly isDirty: boolean },
        private readonly save: () => void,
    ) {}

    documentChanged(): void {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => {
            this.timer = undefined;
            if (this.document.isDirty) this.save();
        }, DESIGN_IQ_SAVE_DEBOUNCE_MS);
    }

    dispose(): void {
        clearTimeout(this.timer);
        this.timer = undefined;
    }
}

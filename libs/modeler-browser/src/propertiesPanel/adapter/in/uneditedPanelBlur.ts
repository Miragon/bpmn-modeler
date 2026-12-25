/** preact/compat hears `onBlur` as `focusout`; the FEEL editor's CodeMirror listens to `blur`. */
export const PANEL_BLUR_EVENTS = ["blur", "focusout"] as const;

type PanelField = HTMLInputElement | HTMLTextAreaElement;

function panelFieldOf(target: EventTarget | null): PanelField | undefined {
    if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) {
        return undefined;
    }
    const inPanel = target.closest(".bio-properties-panel [data-entry-id]") !== null;
    // A combobox closes its list on blur and commits nothing.
    return inPanel && target.getAttribute("role") !== "combobox" ? target : undefined;
}

function shownBy(field: PanelField): string {
    return field.type === "checkbox" ? String((field as HTMLInputElement).checked) : field.value;
}

/**
 * Keeps the blur of a properties panel field from the panel library, unless the field
 * still shows what the user entered since it took the focus, until the returned function
 * is called. On blur the library commits the trimmed value the control shows, and a
 * control cannot show every stored value: a text input drops line breaks, a number input
 * shows a text as empty.
 */
export function holdUneditedPanelBlur(): () => void {
    const entered = new WeakMap<PanelField, string>();
    const stop = new AbortController();
    const listening = { capture: true, signal: stop.signal };

    const holdBack = (event: Event): void => {
        const field = event.currentTarget as PanelField;
        if (entered.get(field) !== shownBy(field)) {
            event.stopImmediatePropagation();
        }
    };
    const onFocus = (event: Event): void => {
        const field = panelFieldOf(event.target);
        if (!field) {
            return;
        }
        entered.delete(field);
        // A capture listener on the field runs before the library's own listener there.
        for (const type of PANEL_BLUR_EVENTS) field.addEventListener(type, holdBack, listening);
    };
    const onEdit = (event: Event): void => {
        const field = panelFieldOf(event.target);
        if (field) {
            entered.set(field, shownBy(field));
        }
    };
    // The library draws a pasted text itself, after the event and without an input event.
    const onPaste = (event: Event): void => {
        const field = panelFieldOf(event.target);
        if (!field) {
            return;
        }
        const before = shownBy(field);
        setTimeout(() => {
            if (shownBy(field) !== before) {
                entered.set(field, shownBy(field));
            }
        });
    };

    document.addEventListener("focusin", onFocus, listening);
    document.addEventListener("input", onEdit, listening);
    document.addEventListener("paste", onPaste, listening);
    return () => stop.abort();
}

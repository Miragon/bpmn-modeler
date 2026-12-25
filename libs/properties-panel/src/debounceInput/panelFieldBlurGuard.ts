import { PANEL_BLUR_EVENTS } from "@miragon/bpmn-modeler-browser";

import { PANEL_FIELD_CONTAINERS } from "./panelFieldText";

/**
 * Takes the focus out of a focused panel or pop-up field without the panel's
 * blur commit. Removing a focused field fires its blur, and the text fields'
 * blur handler commits the trimmed value outside the debounce, so before an
 * import it would edit the element the import removes.
 */
export function blurPanelFieldWithoutCommit(): boolean {
    const focused = document.activeElement;
    if (!(focused instanceof HTMLElement) || !focused.closest(PANEL_FIELD_CONTAINERS)) {
        return false;
    }
    // A capture listener on the target runs before the panel's own listener there.
    const holdBack = (event: Event): void => event.stopImmediatePropagation();
    for (const type of PANEL_BLUR_EVENTS)
        focused.addEventListener(type, holdBack, { capture: true });
    try {
        focused.blur();
    } finally {
        for (const type of PANEL_BLUR_EVENTS) {
            focused.removeEventListener(type, holdBack, { capture: true });
        }
    }
    return true;
}

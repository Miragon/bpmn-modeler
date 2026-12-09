const PANEL_FIELD_CONTAINERS = ".bio-properties-panel, .bio-properties-panel-popup";

/**
 * Takes the focus out of a focused panel or pop-up field without the panel's
 * blur commit. Removing a focused field fires its blur, and the text fields'
 * blur handler commits the trimmed value outside the debounce, so before an
 * import it would edit the element the import removes.
 */
export function blurPanelFieldWithoutCommit(): void {
    const focused = document.activeElement;
    if (!(focused instanceof HTMLElement) || !focused.closest(PANEL_FIELD_CONTAINERS)) {
        return;
    }
    // A capture listener on the target runs before the panel's own `onBlur` there.
    const holdBack = (event: Event): void => event.stopImmediatePropagation();
    focused.addEventListener("blur", holdBack, { capture: true });
    try {
        focused.blur();
    } finally {
        focused.removeEventListener("blur", holdBack, { capture: true });
    }
}

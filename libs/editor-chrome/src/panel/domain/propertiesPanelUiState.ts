/** Per-editor properties-panel UI state that survives a tab-switch rebuild. */
export interface PropertiesPanelUiState {
    panelScroll?: number;
    /**
     * Positional rather than by label, so it survives a language switch. Absent
     * until a group header first changes; an empty list means no group was open.
     */
    expandedGroupIndexes?: number[];
    /** Absent until the user first toggles the panel; the host's global default applies until then. */
    panelVisible?: boolean;
    /** The width (px) the panel opens at; absent until the user first drags it. */
    panelWidth?: number;
}

export function hasGroupsOrScrollToRestore(
    saved: PropertiesPanelUiState | undefined,
): saved is PropertiesPanelUiState {
    return saved?.expandedGroupIndexes != null || saved?.panelScroll != null;
}

/** Without a saved list the panel keeps its own default expansion. */
export function groupIndexesToToggle(
    openGroups: readonly boolean[],
    expandedGroupIndexes: readonly number[] | undefined,
): number[] {
    if (!expandedGroupIndexes) {
        return [];
    }
    const wanted = new Set(expandedGroupIndexes);
    return openGroups.flatMap((isOpen, index) => (isOpen === wanted.has(index) ? [] : [index]));
}

export function openGroupIndexes(openGroups: readonly boolean[]): number[] {
    return openGroups.flatMap((isOpen, index) => (isOpen ? [index] : []));
}

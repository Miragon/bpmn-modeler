const ARROW = ".bio-properties-panel-arrow";
const COLLAPSIBLE_ENTRY = ".bio-properties-panel-collapsible-entry";
const COLLAPSIBLE_HEADER = ".bio-properties-panel-collapsible-entry-header";

/**
 * What drawing the panel again from scratch drops: a list item keeps its open
 * state in component state, not in the layout, and the focused control leaves
 * with the old DOM. A remount for the editing lock and a re-import both draw it so.
 */
export interface PanelViewState {
    readonly openEntryIds: readonly string[];
    /** Selectors of the controls to focus again, the closest to the focused one first. */
    readonly focusTargets: readonly string[];
}

function entry(id: string): string {
    return `${COLLAPSIBLE_ENTRY}[data-entry-id="${CSS.escape(id)}"]`;
}

function entryToggle(id: string): string {
    return `${entry(id)} > ${COLLAPSIBLE_HEADER} > ${ARROW}`;
}

function groupToggle(id: string): string {
    return `[data-group-id="${CSS.escape(id)}"] > .bio-properties-panel-group-header ${ARROW}`;
}

// A field the lock makes inert or disabled cannot take the focus back, so its
// list item's and then its section's toggle follow, which the lock leaves usable.
function focusTargetsOf(container: Element, focused: Element | null): string[] {
    if (!(focused instanceof HTMLElement) || !container.contains(focused)) {
        return [];
    }
    const targets: string[] = [];
    if (focused.id) targets.push(`#${CSS.escape(focused.id)}`);
    const entryId = focused.closest(COLLAPSIBLE_ENTRY)?.getAttribute("data-entry-id");
    if (entryId) targets.push(entryToggle(entryId));
    const groupId = focused.closest("[data-group-id]")?.getAttribute("data-group-id");
    if (groupId) targets.push(groupToggle(groupId));
    return targets;
}

/** The ids of the list items `container` shows open. */
export function readOpenListItems(container: ParentNode): string[] {
    return [...container.querySelectorAll(`${COLLAPSIBLE_ENTRY}.open[data-entry-id]`)].map((open) =>
        open.getAttribute("data-entry-id")!,
    );
}

// The header toggles the item, so only a closed one is clicked. The panel draws the
// item open in a later microtask.
function openListItem(closed: Element): void {
    closed.querySelector<HTMLElement>(`:scope > ${COLLAPSIBLE_HEADER}`)?.click();
}

/** Opens the closed list items of `ids` that `container` draws; whether one was closed. */
export function reopenListItems(container: ParentNode, ids: readonly string[]): boolean {
    const closed = ids.flatMap((id) => [...container.querySelectorAll(`${entry(id)}:not(.open)`)]);
    closed.forEach(openListItem);
    return closed.length > 0;
}

/** Opens each closed list item `node` sits in, whose entries the panel hides; whether one was closed. */
export function openListItemsAround(node: Element): boolean {
    const closed: Element[] = [];
    for (
        let item = node.closest(COLLAPSIBLE_ENTRY);
        item;
        item = item.parentElement?.closest(COLLAPSIBLE_ENTRY) ?? null
    ) {
        if (!item.classList.contains("open")) closed.push(item);
    }
    closed.forEach(openListItem);
    return closed.length > 0;
}

export function readPanelViewState(container: Element): PanelViewState {
    return {
        openEntryIds: readOpenListItems(container),
        focusTargets: focusTargetsOf(container, container.ownerDocument.activeElement),
    };
}

/** Reopens the list items and refocuses the control a {@link PanelViewState} recorded. */
export function restorePanelViewState(container: HTMLElement, state: PanelViewState): void {
    reopenListItems(container, state.openEntryIds);
    if (state.focusTargets.length === 0) {
        return;
    }
    const document = container.ownerDocument;
    for (const selector of state.focusTargets) {
        const target = container.querySelector<HTMLElement>(selector);
        target?.focus();
        if (target && document.activeElement === target) return;
    }
    // The panel's own container takes the focus, so it does not fall to the page.
    container.focus();
}

/**
 * The view a failed import's redraw dropped, as the lock change after it finds the
 * panel: the focus stays where it is in the panel, and is not taken back from outside it.
 */
export function droppedViewAfter(
    dropped: PanelViewState,
    now: PanelViewState,
    container: Element,
): PanelViewState {
    if (now.focusTargets.length > 0) {
        return { ...dropped, focusTargets: now.focusTargets };
    }
    const document = container.ownerDocument;
    const focusLost = document.activeElement === null || document.activeElement === document.body;
    return focusLost ? dropped : { ...dropped, focusTargets: [] };
}

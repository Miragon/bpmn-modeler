/**
 * Public API surface the resizer returns.  Lets higher layers
 * (state persistence, initial-state restoration) observe and drive the
 * properties-panel visibility without touching the DOM directly.
 */
export interface PropertiesPanelHandle {
    isVisible(): boolean;

    /**
     * Programmatically show or hide the panel.  No-op when the panel is
     * already in the requested state (keeps listeners free of spurious
     * notifications).  A collapsed panel reopens at its open width, like the
     * toggle button.
     */
    setVisible(visible: boolean): void;

    /**
     * Subscribe to visibility transitions.  Listeners are invoked with the
     * new visibility (`true` = visible) immediately after a transition, both
     * from programmatic {@link setVisible} calls and from user drag / toggle
     * interactions.  There is no per-listener unsubscribe; {@link dispose}
     * drops them all.
     */
    onVisibilityChanged(callback: (visible: boolean) => void): void;

    /**
     * Sets the width (px) the panel opens at, without notifying
     * {@link onOpenWidthChanged}. Applied at once to an open panel; a collapsed
     * one keeps it for its next reveal.
     */
    setOpenWidth(width: number): void;

    /**
     * Subscribe to the open width a drag leaves the panel at, reported once on
     * release and only when the drag changed it. A drag that ends collapsed
     * keeps the previous open width and reports nothing.
     */
    onOpenWidthChanged(callback: (width: number) => void): void;

    /**
     * Ends an open drag, removes every listener the resizer installed and the
     * toggle button it appended. The panel keeps its current visibility and
     * width, so a later `initResizer` on the same markup takes over
     * from there; {@link setVisible} on the disposed handle no longer changes
     * it. Repeated calls are no-ops.
     */
    dispose(): void;
}

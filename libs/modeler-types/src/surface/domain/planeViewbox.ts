/**
 * A viewbox is plane-relative, so it goes back only onto the plane it was taken
 * on: the one rule for the view restore and the search pad's Escape. A snapshot
 * that names no plane goes onto the one shown.
 */
export function restoresViewboxOn(
    capturedRootId: string | undefined,
    shownRootId: string | undefined,
): boolean {
    return capturedRootId === undefined || capturedRootId === shownRootId;
}

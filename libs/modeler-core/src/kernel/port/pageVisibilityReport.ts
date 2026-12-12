import { PageVisibility } from "../domain/pageVisibility";

/**
 * A host's report of whether its page is drawn, kept hidden or torn down. One
 * member, so a host reports both or neither: a page owed an import while
 * hidden is paid only when the change is reported.
 */
export interface PageVisibilityReport {
    current(): PageVisibility;
    /** Fires with {@link current} on a view state change; it may repeat a value. */
    onDidChange(callback: (page: PageVisibility) => void): { dispose(): void };
}

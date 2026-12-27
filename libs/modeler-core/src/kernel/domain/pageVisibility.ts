import type { ImportCadence } from "@miragon/bpmn-modeler-types/domain";

/** An editor's or diff pane's page: drawn, alive behind another tab, or torn down until it is shown again. */
export type PageVisibility = "shown" | "keptHidden" | "unloaded";

/**
 * `keptWhenHidden`: the host keeps the page alive while its tab is hidden.
 * `parked`: the host blanked the page while hidden; it boots once shown.
 */
export function pageVisibility(page: {
    visible: boolean;
    keptWhenHidden: boolean;
    parked?: boolean;
}): PageVisibility {
    if (page.visible) return "shown";
    return page.keptWhenHidden && !page.parked ? "keptHidden" : "unloaded";
}

/** Whether a post can reach the page: one torn down while hidden has nothing to take it. */
export function canReceivePosts(page: PageVisibility): boolean {
    return page !== "unloaded";
}

/**
 * Whether a post to `page` goes out now: a page kept alive behind another tab
 * is owed its language and a diff pane's file until it is shown, since their
 * re-import clears the undo history unannounced and a stale label language or
 * pane costs the user nothing while hidden. An unloaded page is posted to as
 * before: the host drops the post, and the page asks again when it loads.
 * `undefined`: the host reports no visibility, so its page counts as shown.
 */
export function postsNow(page: PageVisibility | undefined): boolean {
    return page !== "keptHidden";
}

/**
 * How a document render reaches a page: imported at the shown cadence, or at
 * the hidden one, or not at all, since the host parks the hidden page instead.
 */
export type DocumentDelivery = ImportCadence | "park";

/** What a page kept hidden would cost to keep importing, and whether its host can park it. */
export interface HiddenPageCost {
    readonly hostParks: boolean;
    /** Its imports are slow enough to freeze the shown pages it shares a renderer with. */
    readonly heavy: boolean;
    /** It imported the last text it was sent, so no text or edit waits for an import. */
    readonly caughtUp: boolean;
}

const NOT_PARKABLE: HiddenPageCost = { hostParks: false, heavy: false, caughtUp: false };

/**
 * A page kept hidden still imports the document, at a slower cadence: script
 * tabs edit through it, and it must not report data from an older text. A
 * heavy one that imported all it was sent is parked instead: it would freeze
 * every shown page for as long as each import takes, and it boots with the
 * newest text once shown. `undefined`: the host reports no visibility, so its
 * page counts as shown.
 */
export function documentDelivery(
    page: PageVisibility | undefined,
    hidden: HiddenPageCost = NOT_PARKABLE,
): DocumentDelivery {
    if (page !== "keptHidden") return "shown";
    return hidden.hostParks && hidden.heavy && hidden.caughtUp ? "park" : "hidden";
}

/** A post sent to a page now, or owed to it until it is shown. */
export type OwedOrPosted = "post" | "owe";

/** Whether a page, now `page`, is paid the posts kept from it: only a drawn one is. */
export function settlesOwedPosts(page: PageVisibility): boolean {
    return page === "shown";
}

/** Whether the user can see the page; no report counts as shown. */
export function isShown(page: PageVisibility | undefined): boolean {
    return page === undefined || page === "shown";
}

/** A command that reads or changes a page acts only on one the user can see. */
export function takesCommands(page: PageVisibility | undefined): boolean {
    return isShown(page);
}

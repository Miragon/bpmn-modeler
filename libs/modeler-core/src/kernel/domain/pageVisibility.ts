import type { ImportCadence } from "@miragon/bpmn-modeler-types/domain";

/** An editor's or diff pane's page: drawn, alive behind another tab, or torn down until it is shown again. */
export type PageVisibility = "shown" | "keptHidden" | "unloaded";

/** `keptWhenHidden`: the host keeps the page alive while its tab is hidden. */
export function pageVisibility(page: {
    visible: boolean;
    keptWhenHidden: boolean;
    parked?: boolean;
}): PageVisibility {
    if (page.visible) return "shown";
    return page.keptWhenHidden ? "keptHidden" : "unloaded";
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

/** How a document render reaches a page: imported at the shown cadence, or at the hidden one. */
export type DocumentDelivery = ImportCadence | "park";

export interface HiddenPageCost {
    readonly hostParks: boolean;
    readonly heavy: boolean;
    readonly caughtUp: boolean;
}

const NOT_PARKABLE: HiddenPageCost = { hostParks: false, heavy: false, caughtUp: false };

/**
 * A page kept hidden still imports the document, at a slower cadence: script
 * tabs edit through it, and it must not report data from an older text.
 * `undefined`: the host reports no visibility, so its page counts as shown.
 */
export function documentDelivery(
    page: PageVisibility | undefined,
    _hidden: HiddenPageCost = NOT_PARKABLE,
): DocumentDelivery {
    return page === "keptHidden" ? "hidden" : "shown";
}

/** A post sent to a page now, or owed to it until it is shown. */
export type OwedOrPosted = "post" | "owe";

/** Whether a page, now `page`, is paid the posts kept from it: only a drawn one is. */
export function settlesOwedPosts(page: PageVisibility): boolean {
    return page === "shown";
}

/** A command that reads or changes a page acts only on one the user can see; no report counts as shown. */
export function takesCommands(page: PageVisibility | undefined): boolean {
    return page === undefined || page === "shown";
}

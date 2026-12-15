/** An editor's or diff pane's page: drawn, alive behind another tab, or torn down until it is shown again. */
export type PageVisibility = "shown" | "keptHidden" | "unloaded";

/** `keptWhenHidden`: the host keeps the page alive while its tab is hidden. */
export function pageVisibility(page: {
    visible: boolean;
    keptWhenHidden: boolean;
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
 * imports nothing until it is shown, since a hidden frame may lay a diagram
 * out wrong (Theia hides it with `display: none`) and spends CPU for nothing.
 * An unloaded page is posted to as before: the host drops the post, and the
 * page asks again when it loads. `undefined`: the host reports no visibility,
 * so its page counts as shown.
 */
export function postsNow(page: PageVisibility | undefined): boolean {
    return page !== "keptHidden";
}

export type DocumentDelivery = "shown" | "hidden";

export function documentDelivery(_page: PageVisibility | undefined): DocumentDelivery {
    return "shown";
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

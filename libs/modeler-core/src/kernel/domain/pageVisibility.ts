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

/**
 * A page kept alive behind another tab imports nothing until it is shown: a
 * hidden frame may lay a diagram out wrong (Theia hides it with
 * `display: none`) and spends CPU for nothing. An unloaded page is posted to
 * as before: the host drops the post, and the page asks again when it loads.
 */
export function takesImportNow(page: PageVisibility): boolean {
    return page !== "keptHidden";
}

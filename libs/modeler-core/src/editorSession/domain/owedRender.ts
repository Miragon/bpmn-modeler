/** An editor's page: drawn, alive behind another tab, or torn down until it is shown again. */
export type PageVisibility = "shown" | "keptHidden" | "unloaded";

/** `keptWhenHidden`: the host keeps the page alive while its tab is hidden. */
export function pageVisibility(panel: {
    visible: boolean;
    keptWhenHidden: boolean;
}): PageVisibility {
    if (panel.visible) return "shown";
    return panel.keptWhenHidden ? "keptHidden" : "unloaded";
}

/**
 * A page kept alive behind another tab imports no document: a hidden frame may
 * lay a diagram out wrong (Theia hides it with `display: none`) and spends CPU
 * for nothing. It owes the page one render with the newest text once shown.
 * An unloaded page is posted to as before: the host rejects the post, and the
 * page asks for its document itself when it loads again.
 */
export class OwedRender {
    private owed = false;

    render(page: PageVisibility): "post" | "owe" {
        this.owed = page === "keptHidden";
        return this.owed ? "owe" : "post";
    }

    /** Whether the page, now `page`, is due the render kept from it; a due render is settled. */
    pageChanged(page: PageVisibility): boolean {
        if (page !== "shown" || !this.owed) return false;
        this.owed = false;
        return true;
    }
}

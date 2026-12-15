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
 * Whether a post to `page` goes out now: a page kept alive behind another tab
 * imports nothing until it is shown, since a hidden frame may lay a diagram
 * out wrong (Theia hides it with `display: none`) and spends CPU for nothing.
 * An unloaded page is posted to as before: the host drops the post, and the
 * page asks again when it loads. `undefined`: the host reports no visibility,
 * so its page counts as shown.
 */
export function postsNow(page: PageVisibility | undefined): boolean {
    // SPIKE #3144: SPIKE_HIDDEN_PAGE=import keeps a hidden page importing (option A).
    if (spikeHiddenPageImports()) return true;
    return page !== "keptHidden";
}

/** A post sent to a page now, or owed to it until it is shown. */
export type OwedOrPosted = "post" | "owe";

/** Whether a page, now `page`, is paid the posts kept from it: only a drawn one is. */
export function settlesOwedPosts(page: PageVisibility): boolean {
    return page === "shown";
}

function spikeHiddenPageImports(): boolean {
    return spikeHiddenPageMode() !== undefined;
}

/**
 * SPIKE #3144: `import` posts to a hidden page as to a shown one; `cadence` also marks the post hidden, so the
 * page throttles it to max(floor, factor x last import), and re-posts the newest render unmarked on show;
 * `post-only` marks it so the page takes the post but skips the import, and re-posts on show.
 */
export type SpikeHiddenPageMode = "import" | "cadence" | "post-only";

export function spikeHiddenPageMode(): SpikeHiddenPageMode | undefined {
    const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
    const mode = env?.SPIKE_HIDDEN_PAGE;
    return mode === "import" || mode === "cadence" || mode === "post-only" ? mode : undefined;
}

/** SPIKE #3144: the mark a render to a kept-hidden page carries, or `undefined` when it is posted unmarked. */
export function spikeHiddenMark(
    page: PageVisibility | undefined,
): { mode: "cadence" | "post-only"; floorMs: number; factor: number } | undefined {
    const mode = spikeHiddenPageMode();
    if (page !== "keptHidden" || (mode !== "cadence" && mode !== "post-only")) return undefined;
    const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
    return {
        mode,
        floorMs: Number(env?.SPIKE_CADENCE_FLOOR_MS ?? 2000),
        factor: Number(env?.SPIKE_CADENCE_FACTOR ?? 4),
    };
}

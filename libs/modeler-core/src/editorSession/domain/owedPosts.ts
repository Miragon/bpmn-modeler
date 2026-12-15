import {
    OwedOrPosted,
    PageVisibility,
    postsNow,
    settlesOwedPosts,
    spikeHiddenPageMode,
} from "../../kernel/domain/pageVisibility";

/** What a page re-imports when it gets it: the document's newest text, or the language its labels are drawn in. */
export type OwedPost = "language" | "document";

// The document first: the language's re-import clears the undo history unannounced,
// and the document's import must still find that history to owe its hint.
const CATCH_UP_ORDER: readonly OwedPost[] = ["document", "language"];

/**
 * The posts kept from a page while it is kept hidden ({@link postsNow}), owed
 * to it once it is shown: each kind once, with the newest value then.
 */
export class OwedPosts {
    private readonly payable = new Set<OwedPost>();
    private readonly owed = new Set<OwedPost>();

    /** Something posts `kind` again once the page is shown; until then a kind is posted even to a hidden page. */
    paidOnShow(kind: OwedPost): void {
        this.payable.add(kind);
    }

    post(kind: OwedPost, page: PageVisibility | undefined): OwedOrPosted {
        // SPIKE #3144: in `cadence` and `post-only` a hidden page is posted to, and still re-posted the newest
        // document once shown, unmarked, so it imports at once if it is behind.
        const spikeMode = spikeHiddenPageMode();
        if (kind === "document" && page === "keptHidden" && this.payable.has(kind) && (spikeMode === "cadence" || spikeMode === "post-only")) {
            this.owed.add(kind);
            return "post";
        }
        if (!this.payable.has(kind) || postsNow(page)) {
            this.owed.delete(kind);
            return "post";
        }
        this.owed.add(kind);
        return "owe";
    }

    /** What the page, now `page`, is due of the posts kept from it; a due post is settled. */
    pageChanged(page: PageVisibility): readonly OwedPost[] {
        if (!settlesOwedPosts(page)) return [];
        const due = CATCH_UP_ORDER.filter((kind) => this.owed.has(kind));
        this.owed.clear();
        return due;
    }
}

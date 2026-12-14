import {
    OwedOrPosted,
    PageVisibility,
    postsNow,
    settlesOwedPosts,
} from "../../kernel/domain/pageVisibility";

/**
 * What a page kept hidden is owed once shown: the document's newest text and
 * the language its labels are drawn in, which it re-imports, and the script-tab
 * edits held back while it was owed its document.
 */
export type OwedPost = "language" | "document" | "scriptEdits";

// The document first: the language's re-import clears the undo history unannounced,
// and the document's import must still find that history to owe its hint. Script
// edits follow the document, so the page syncs them at the revision it then holds.
const CATCH_UP_ORDER: readonly OwedPost[] = ["document", "scriptEdits", "language"];

// A page owed its document syncs a script edit at the revision it last imported.
// Each such sync is merged and advances the revision, so a burst of them outruns
// the revision texts the core keeps to merge the next one.
const HELD_ONLY_BEHIND: Partial<Record<OwedPost, OwedPost>> = { scriptEdits: "document" };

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
        const heldBehind = HELD_ONLY_BEHIND[kind];
        if (
            !this.payable.has(kind) ||
            postsNow(page) ||
            (heldBehind !== undefined && !this.owed.has(heldBehind))
        ) {
            this.owed.delete(kind);
            return "post";
        }
        this.owed.add(kind);
        return "owe";
    }

    isOwed(kind: OwedPost): boolean {
        return this.owed.has(kind);
    }

    /** What the page, now `page`, is due of the posts kept from it; a due post is settled. */
    pageChanged(page: PageVisibility): readonly OwedPost[] {
        if (!settlesOwedPosts(page)) return [];
        const due = CATCH_UP_ORDER.filter((kind) => this.owed.has(kind));
        this.owed.clear();
        return due;
    }
}

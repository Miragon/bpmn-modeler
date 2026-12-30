import {
    DocumentDelivery,
    documentDelivery,
    HiddenPageCost,
    OwedOrPosted,
    PageVisibility,
    postsNow,
    settlesOwedPosts,
} from "../../kernel/domain/pageVisibility";

/** What a page re-imports when it gets it: the document's newest text, or the language its labels are drawn in. */
export type OwedPost = "language" | "document";

// The document first: the language's re-import clears the undo history unannounced,
// and the document's import must still find that history to owe its hint.
const CATCH_UP_ORDER: readonly OwedPost[] = ["document", "language"];

/**
 * The posts a page kept hidden is owed once it is shown, each kind once with
 * the newest value then: the language kept from it ({@link postsNow}), and the
 * document sent to it marked hidden, which it imports at the shown cadence only
 * once it gets it unmarked ({@link documentDelivery}).
 */
export class OwedPosts {
    private readonly payable = new Set<OwedPost>();
    private readonly owed = new Set<OwedPost>();

    /** Something posts `kind` again once the page is shown; until then a kind is posted to a hidden page as to a shown one. */
    paidOnShow(kind: OwedPost): void {
        this.payable.add(kind);
    }

    post(kind: "language", page: PageVisibility | undefined): OwedOrPosted {
        if (!this.payable.has(kind) || postsNow(page)) {
            this.owed.delete(kind);
            return "post";
        }
        this.owed.add(kind);
        return "owe";
    }

    /**
     * A parked page is owed nothing: it boots with the newest text once shown.
     * Nor does a render that `repeats` a text already posted owe one: that post did, if it had to.
     */
    postDocument(
        page: PageVisibility | undefined,
        hidden?: HiddenPageCost,
        { repeats = false } = {},
    ): DocumentDelivery {
        const delivery = this.payable.has("document") ? documentDelivery(page, hidden) : "shown";
        if (delivery !== "hidden") this.owed.delete("document");
        else if (!repeats) this.owed.add("document");
        return delivery;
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

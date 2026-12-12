import { PageVisibility, takesImportNow } from "../../kernel/domain/pageVisibility";

/** What a page re-imports when it gets it: the document's newest text, or the language its labels are drawn in. */
export type OwedPost = "language" | "document";

// The document first: the language's re-import clears the undo history unannounced,
// and the document's import must still find that history to owe its hint.
const CATCH_UP_ORDER: readonly OwedPost[] = ["document", "language"];

/**
 * The posts kept from a page while it is kept hidden ({@link takesImportNow}),
 * owed to it once it is shown: each kind once, with the newest value then.
 */
export class OwedRender {
    private readonly owed = new Set<OwedPost>();

    post(kind: OwedPost, page: PageVisibility): "post" | "owe" {
        if (takesImportNow(page)) {
            this.owed.delete(kind);
            return "post";
        }
        this.owed.add(kind);
        return "owe";
    }

    /** What the page, now `page`, is due of the posts kept from it; a due post is settled. */
    pageChanged(page: PageVisibility): readonly OwedPost[] {
        if (page !== "shown") return [];
        const due = CATCH_UP_ORDER.filter((kind) => this.owed.has(kind));
        this.owed.clear();
        return due;
    }
}

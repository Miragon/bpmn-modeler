import {
    OwedOrPosted,
    PageVisibility,
    postsNow,
    settlesOwedPosts,
} from "../../kernel/domain/pageVisibility";
import {
    type DiffPaneImport,
    fileOwed,
    owedFileShown,
    type SendFileStep,
    type WaitStep,
} from "./diffPaneImport";

/** The file kept from a diff pane while it is kept hidden ({@link postsNow}), sent once the pane is shown. */
export class OwedPaneFile {
    private owed: DiffPaneImport | undefined;

    send(next: DiffPaneImport, page: PageVisibility | undefined): OwedOrPosted {
        if (postsNow(page)) {
            this.owed = undefined;
            return "post";
        }
        this.owed = fileOwed(this.owed, next);
        return "owe";
    }

    /**
     * What the pane, now `page`, is due: `undefined` while it stays hidden. A
     * shown pane settles the debt, sent the document's text as it is now.
     */
    pageChanged(
        page: PageVisibility,
        current: DiffPaneImport | undefined,
        documentText: string,
    ): SendFileStep | WaitStep | undefined {
        if (!settlesOwedPosts(page)) return undefined;
        const owed = this.owed;
        this.owed = undefined;
        return owed ? owedFileShown(current, owed, documentText) : { kind: "wait" };
    }
}

import { DocumentSyncOutcome } from "./documentWrite";

/** A page edit the core processed, a sync or a save flush, and the text the page says it made the edit on. */
export interface PageEdit {
    readonly revision: number;
    readonly content: string;
    readonly baseContent?: string;
    /** The page's name for a sync; a save flush has none, since its edits go out as a sync too. */
    readonly syncId?: string;
}

// A write the host refused, or that threw, leaves the document without the edit the page goes on showing.
const WRITTEN_AGAIN: ReadonlySet<DocumentSyncOutcome> = new Set(["refused", "failed"]);

/** What a page edit says about the text it was made on. */
export type PageEditAt = Pick<PageEdit, "revision" | "baseContent">;

/**
 * The text a page edit was made on, so an edit that crossed an outside change
 * can be merged however far the document moved on. Every export of the page,
 * a sync's or a save flush's, is made from the canvas the one before it was
 * made from, and the core processes them in order, so an edit at a revision is
 * made on the content of the edit processed there last, whether the core wrote
 * it, merged it or dropped it. Not where the host refused that edit's write or
 * it threw: the next export holds that edit again, as a change the document
 * never took, so it is made on what that edit was made on. Before any edit, it
 * is made on the text the page imported, which the page sends with its exports
 * until a sync carried it. It sends it again after a flush, which the core may
 * never write, so an edit that names the import the last edit was made on is
 * made on that edit too.
 */
export class PageSyncBase {
    private last:
        | {
              readonly revision: number;
              readonly content: string;
              readonly importedText: string | undefined;
          }
        | undefined;

    baseOf({ revision, baseContent }: PageEditAt): string | undefined {
        const last = this.last?.revision === revision ? this.last : undefined;
        if (last && (baseContent === undefined || baseContent === last.importedText)) {
            return last.content;
        }
        return baseContent;
    }

    processed(edit: PageEdit, outcome: DocumentSyncOutcome): void {
        const { revision, baseContent } = edit;
        const content = WRITTEN_AGAIN.has(outcome) ? this.baseOf(edit) : edit.content;
        if (content === undefined) return;
        const importedText =
            baseContent ?? (this.last?.revision === revision ? this.last.importedText : undefined);
        this.last = { revision, content, importedText };
    }
}

import { DocumentSyncOutcome } from "./documentWrite";

/** A page edit the core processed, a sync or a save flush, and the text the page says it made the edit on. */
export interface PageEdit {
    readonly revision: number;
    readonly content: string;
    readonly baseContent?: string;
}

/** What a page edit says about the text it was made on. */
export type PageEditAt = Pick<PageEdit, "revision" | "baseContent">;

/**
 * The text a page edit was made on, so an edit that crossed an outside change
 * can be merged however far the document moved on. Every export of the page,
 * a sync's or a save flush's, is made from the canvas the one before it was
 * made from, and the core processes them in order, so an edit at a revision is
 * made on the content of the edit processed there last, whatever became of it.
 * Before that, it is made on the text the page imported, which the page sends
 * with its exports until a sync carried it. It sends it again after a flush,
 * which the core may never write, so an edit that names the import the last
 * edit was made on is made on that edit too.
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

    processed({ revision, content, baseContent }: PageEdit, _outcome: DocumentSyncOutcome): void {
        const importedText =
            baseContent ?? (this.last?.revision === revision ? this.last.importedText : undefined);
        this.last = { revision, content, importedText };
    }
}

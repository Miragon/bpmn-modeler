import { UnwrittenEditSource } from "./droppedEditNotice";

/** A page edit the core processed, and the text the page says it made the edit on. */
export interface PageEdit {
    readonly via: UnwrittenEditSource;
    readonly revision: number;
    readonly content: string;
    readonly baseContent?: string;
}

/** What a page edit says about the text it was made on. */
export type PageEditAt = Pick<PageEdit, "revision" | "baseContent">;

/**
 * The text a page edit was made on, so an edit that crossed an outside change
 * can be merged however far the document moved on: the page sends the text it
 * imported with its first edit after that import, and every later sync at that
 * revision is made on the content of the one before it, which the core has
 * since it processes syncs in order. A save's flush does not move the page's
 * own text, so it moves nothing here either.
 */
export class PageSyncBase {
    private lastSync: { readonly revision: number; readonly content: string } | undefined;

    baseOf(edit: PageEditAt): string | undefined {
        if (edit.baseContent !== undefined) return edit.baseContent;
        return this.lastSync?.revision === edit.revision ? this.lastSync.content : undefined;
    }

    processed({ via, revision, content }: PageEdit): void {
        if (via === "sync") this.lastSync = { revision, content };
    }
}

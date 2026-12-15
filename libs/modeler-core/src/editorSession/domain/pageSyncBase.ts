import { UnwrittenEditSource } from "./droppedEditNotice";

/** A page edit the core processed, and the text the page says it made the edit on. */
export interface PageEdit {
    readonly via: UnwrittenEditSource;
    readonly revision: number;
    readonly content: string;
    readonly baseContent?: string;
}

export class PageSyncBase {
    baseOf(_edit: Pick<PageEdit, "revision" | "baseContent">): string | undefined {
        return undefined;
    }

    processed(_edit: PageEdit): void {
        return;
    }
}

import { sameDocumentText } from "./documentWrite";

/** The core's write of a page edit merged into `theirs`, the document's text at `revision`, which then advanced. */
export interface OwnMerge {
    readonly revision: number;
    readonly theirs: string;
    readonly written: string;
}

/**
 * The merges of a page's edits the document took one after the other with no
 * other change between them: a page that imported the text the first merged
 * into makes its next edit on it, without them.
 */
export class OwnMergedEdits {
    private run:
        { readonly from: number; readonly base: string; to: number; text: string } | undefined;

    merged({ revision, theirs, written }: OwnMerge): void {
        if (this.run && this.run.to === revision && this.run.text === theirs) {
            this.run.to = revision + 1;
            this.run.text = written;
            return;
        }
        this.run = { from: revision, base: theirs, to: revision + 1, text: written };
    }

    /**
     * The document's text after the page's own merged edits, for an edit made
     * at `revision` on `base`; `undefined` unless the first of them merged
     * into that text.
     */
    ownTextOn(revision: number, base: string): string | undefined {
        const run = this.run;
        return run && run.from === revision && sameDocumentText(run.base, base)
            ? run.text
            : undefined;
    }
}

import type { OwnEditTexts } from "@miragon/bpmn-modeler-types/domain";

/**
 * How many texts the page keeps of the edits since one import. A host that
 * settles them without a post leaves them all unanswered, and each is a whole
 * document.
 */
export const TEXTS_KEPT_PER_IMPORT = 8;

/** How many earlier imports keep the texts of edits they took off the canvas. */
export const EARLIER_IMPORTS_KEPT = 3;

interface OwnText {
    /** The number of the sync that carried the text; 0 for the import the edits were made on. */
    readonly n: number;
    readonly content: string;
}

/** One import's texts, oldest first. */
type ImportTexts = readonly OwnText[];

/** Where the last text stands that sync `settled` accounts for; -1 where the page no longer has it. */
const settledAt = (texts: ImportTexts, settled: number): number =>
    texts.filter(({ n }) => n <= settled).length - 1;

const fromSettled = (texts: ImportTexts, settled: number): ImportTexts =>
    texts.slice(Math.max(0, settledAt(texts, settled)));

/**
 * The page's own texts around the edits a host text may lack or bring back.
 * Each import counts on its own: a text exported after one lacks the edits
 * that import took off.
 */
export class OwnTexts {
    /** Since the last import; its edits are on the canvas. */
    private shown: ImportTexts = [];
    /** Of imports whose edits a later one took off and no text has accounted for yet. */
    private earlier: readonly ImportTexts[] = [];

    /** The canvas shows `content`, which accounts for the syncs up to `settled`. */
    imported(content: string, settled: number): void {
        this.earlier = [...this.earlier, this.shown]
            .map((texts) => fromSettled(texts, settled))
            .filter((texts) => texts.length > 1)
            .slice(-EARLIER_IMPORTS_KEPT);
        this.shown = [{ n: 0, content }];
    }

    /** Sync `n` carries `content`, exported from the canvas as it is. */
    sent(n: number, content: string): void {
        if (this.shown.length === 0) return;
        this.shown = [...this.shown, { n, content }].slice(-TEXTS_KEPT_PER_IMPORT);
    }

    /** The host was done with sync `settled` and sent no text, so what it lacks does not come back. */
    answered(settled: number): void {
        this.shown = fromSettled(this.shown, settled);
        this.earlier = this.earlier
            .map((texts) => fromSettled(texts, settled))
            .filter((texts) => texts.length > 1);
    }

    forget(): void {
        this.shown = [];
        this.earlier = [];
    }

    /** The texts around the edits that a text accounting for `settled` takes off the canvas or brings back. */
    around(settled: number): readonly OwnEditTexts[] {
        const broughtBack = this.earlier.map((texts) => ({
            shown: texts[0],
            expected: texts[settledAt(texts, settled)],
        }));
        const takenOff = {
            shown: this.shown[this.shown.length - 1],
            expected: this.shown[settledAt(this.shown, settled)],
        };
        return [...broughtBack, takenOff]
            .filter(({ shown, expected }) => expected !== undefined && expected !== shown)
            .map(({ shown, expected }) => ({ shown: shown.content, expected: expected.content }));
    }
}

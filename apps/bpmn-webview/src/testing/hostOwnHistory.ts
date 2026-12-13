import type {
    EditorHistoryStep,
    HistoryMove,
    HostUndoHistoryResetCause,
} from "@miragon/bpmn-modeler-shared";

export type HostOwnHistoryStep =
    | { readonly kind: "write"; readonly text: string; readonly toIndex: number }
    | { readonly kind: "nothing"; readonly tells?: HostUndoHistoryResetCause };

interface StoredText {
    readonly index: number;
    readonly text: string;
}

const DIRECTION: Record<EditorHistoryStep, -1 | 1> = { undo: -1, redo: 1 };

/**
 * The core's own-edit history of one document (`OwnEditHistory` in
 * libs/modeler-core), with whole texts instead of replacements and no budget:
 * the texts the page synced by its command stack's position, a step written
 * only while the document holds the cursor's text, and a reset that owes its
 * cause once. One instance outlives an emulated host, as the core's history
 * outlives a closed tab or a rebuilt page.
 */
export class HostOwnHistory {
    private texts: StoredText[];
    private cursor = 0;
    private owed: HostUndoHistoryResetCause | undefined;

    private constructor(text: string, owes?: HostUndoHistoryResetCause) {
        this.texts = [{ index: 0, text }];
        this.owed = owes;
    }

    /** `owes`: what a history lost before this one still owes, as an evicted closed one owes `editorClosed`. */
    static startedAt(text: string, owes?: HostUndoHistoryResetCause): HostOwnHistory {
        return new HostOwnHistory(text, owes);
    }

    private get cursorText(): string {
        return this.texts[this.cursor].text;
    }

    /** A reopened editor: the history goes on only on the text it was parked with. */
    resumeWith(currentText: string): void {
        this.outsideChange(currentText);
    }

    pageSynced(text: string, moves: readonly HistoryMove[]): void {
        let index = this.texts[this.cursor].index;
        let keepUpTo = Infinity;
        for (const move of moves) {
            if (move === "execute") keepUpTo = Math.min(keepUpTo, index);
            index += move === "undo" ? -1 : 1;
        }
        if (keepUpTo < this.texts[0].index) {
            this.restartAt(index, text);
            return;
        }
        this.texts = this.texts.filter((stored) => stored.index <= keepUpTo);
        const kept = this.texts.filter((stored) => stored.index !== index);
        kept.push({ index, text });
        kept.sort((a, b) => a.index - b.index);
        this.texts = kept;
        this.cursor = kept.findIndex((stored) => stored.index === index);
    }

    checkpoint(text: string): void {
        this.restartAt(this.texts[this.cursor].index, text);
    }

    outsideChange(text: string): void {
        if (text === this.cursorText) return;
        if (this.texts.some((stored) => stored.text !== this.cursorText)) {
            this.owed = "outsideChange";
        }
        this.checkpoint(text);
    }

    requestStep(step: EditorHistoryStep, currentText: string): HostOwnHistoryStep {
        if (currentText !== this.cursorText) {
            this.outsideChange(currentText);
            return this.nothing();
        }
        for (let at = this.cursor + DIRECTION[step]; this.texts[at]; at += DIRECTION[step]) {
            if (this.texts[at].text !== currentText) {
                return { kind: "write", text: this.texts[at].text, toIndex: this.texts[at].index };
            }
        }
        return this.nothing();
    }

    stepWritten(toIndex: number): void {
        this.cursor = this.texts.findIndex((stored) => stored.index === toIndex);
    }

    private nothing(): HostOwnHistoryStep {
        const tells = this.owed;
        this.owed = undefined;
        return tells ? { kind: "nothing", tells } : { kind: "nothing" };
    }

    private restartAt(index: number, text: string): void {
        this.texts = [{ index, text }];
        this.cursor = 0;
    }
}

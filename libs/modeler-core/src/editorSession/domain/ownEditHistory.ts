import type {
    EditorHistoryStep,
    HistoryMove,
    HostUndoHistoryResetCause,
} from "@miragon/bpmn-modeler-shared";

import {
    replaceBackward,
    replaceForward,
    replacementSize,
    ReversibleReplacement,
    reversibleReplacement,
} from "../../kernel/domain/textReplacement";
import { sameDocumentText } from "./documentWrite";

/** What the core writes for one undo or redo the page's own stack could not take. */
export type OwnHistoryStepTarget =
    | { readonly kind: "write"; readonly text: string; readonly toIndex: number }
    | { readonly kind: "nothing"; readonly tells?: HostUndoHistoryResetCause };

export type OwnHistoryResume = "resumed" | "dropped";

/** No step: the two texts are the same. */
type Step = ReversibleReplacement | undefined;

const STEP_DIRECTION: Record<EditorHistoryStep, -1 | 1> = { undo: -1, redo: 1 };

/**
 * The texts the page synced as its own for one document, by its command
 * stack's position. Only a text the page synced is ever written back, and only
 * while the document holds the text at the cursor, so a step never takes back
 * a change someone else made. The cursor's text is kept whole, every other one
 * as the replacement between it and its stored neighbour; the first stored
 * position is the checkpoint, below which nothing is own.
 */
export class OwnEditHistory {
    /** The command-stack positions that hold a text, ascending. */
    private indices: number[];
    /** `steps[i]` turns the text at `indices[i]` into the one at `indices[i + 1]`. */
    private steps: Step[] = [];
    private cursor = 0;
    private cursorText: string;
    private owed?: HostUndoHistoryResetCause;

    private constructor(text: string, owes?: HostUndoHistoryResetCause) {
        this.indices = [0];
        this.cursorText = text;
        this.owed = owes;
    }

    /** `owes`: what a history the editor lost before this one still owes the user. */
    static startedAt(text: string, owes?: HostUndoHistoryResetCause): OwnEditHistory {
        return new OwnEditHistory(text, owes);
    }

    /**
     * Replays the moves on the cursor and stores `text` where they end: an
     * execute drops every position above it, an undo stops at the checkpoint.
     * A text that changed without a move amends the step the cursor is at.
     */
    pageSynced(text: string, moves: readonly HistoryMove[]): void {
        const floor = this.indices[0];
        let index = this.indices[this.cursor];
        let keepUpTo = Infinity;
        for (const move of moves) {
            switch (move) {
                case "execute":
                    keepUpTo = Math.min(keepUpTo, index);
                    index += 1;
                    break;
                case "undo":
                    index = Math.max(floor, index - 1);
                    break;
                case "redo":
                    index += 1;
                    break;
            }
        }
        this.moveTo(this.positionAtOrBelow(Math.min(index, keepUpTo)));
        this.dropAbove(keepUpTo);
        this.store(index, text);
    }

    /** A text the core wrote that is no step of the page's (a merge, an engine version, a new file's scaffold). */
    checkpoint(text: string): void {
        this.indices = [this.indices[this.cursor]];
        this.steps = [];
        this.cursor = 0;
        this.cursorText = text;
    }

    /** Someone else changed the document: steps from before it would take that change back. */
    outsideChange(text: string): void {
        if (sameDocumentText(text, this.cursorText)) return;
        if (this.hasSteps()) this.owed = "outsideChange";
        this.checkpoint(text);
    }

    /** As VS Code restores a closed file's undo stack only on the same text. */
    resumeWith(currentText: string): OwnHistoryResume {
        if (sameDocumentText(currentText, this.cursorText)) return "resumed";
        this.outsideChange(currentText);
        return "dropped";
    }

    /**
     * The nearest stored text below (undo) or above (redo) the cursor that
     * differs from the document's; `nothing` tells what the history owes, once.
     * A document that does not hold the cursor's text changed unseen.
     */
    requestStep(step: EditorHistoryStep, currentText: string): OwnHistoryStepTarget {
        if (!sameDocumentText(currentText, this.cursorText)) {
            this.outsideChange(currentText);
            return this.nothing();
        }
        const direction = STEP_DIRECTION[step];
        let text = this.cursorText;
        for (
            let at = this.cursor + direction;
            at >= 0 && at < this.indices.length;
            at += direction
        ) {
            text =
                direction < 0 ? backward(text, this.steps[at]) : forward(text, this.steps[at - 1]);
            if (!sameDocumentText(text, currentText)) {
                return { kind: "write", text, toIndex: this.indices[at] };
            }
        }
        return this.nothing();
    }

    stepWritten(toIndex: number): void {
        const at = this.indices.indexOf(toIndex);
        if (at >= 0) this.moveTo(at);
    }

    tellOwed(): HostUndoHistoryResetCause | undefined {
        const owed = this.owed;
        this.owed = undefined;
        return owed;
    }

    /** What the next session of the document owes the user when this history is not kept. */
    causeLostOnClose(): HostUndoHistoryResetCause | undefined {
        return this.hasSteps() ? "editorClosed" : this.owed;
    }

    sizeInCharacters(): number {
        return this.steps.reduce(
            (size, step) => size + (step ? replacementSize(step) : 0),
            this.cursorText.length,
        );
    }

    /** Drops the oldest steps, then the redo tail's newest, until it fits; never the cursor. */
    trimTo(budget: number): void {
        let size = this.sizeInCharacters();
        while (size > budget && this.cursor > 0) {
            size -= stepSize(this.steps.shift());
            this.indices.shift();
            this.cursor--;
        }
        while (size > budget && this.cursor < this.steps.length) {
            size -= stepSize(this.steps.pop());
            this.indices.pop();
        }
    }

    private hasSteps(): boolean {
        return this.steps.some((step) => step !== undefined);
    }

    private nothing(): OwnHistoryStepTarget {
        const tells = this.tellOwed();
        return tells ? { kind: "nothing", tells } : { kind: "nothing" };
    }

    private positionAtOrBelow(index: number): number {
        let at = 0;
        while (at + 1 < this.indices.length && this.indices[at + 1] <= index) at++;
        return at;
    }

    private moveTo(at: number): void {
        while (this.cursor < at) {
            this.cursorText = forward(this.cursorText, this.steps[this.cursor]);
            this.cursor++;
        }
        while (this.cursor > at) {
            this.cursor--;
            this.cursorText = backward(this.cursorText, this.steps[this.cursor]);
        }
    }

    /** Keeps the cursor: callers move it to or below `index` first. */
    private dropAbove(index: number): void {
        const kept = this.positionAtOrBelow(index) + 1;
        this.indices.length = kept;
        this.steps.length = kept - 1;
    }

    private store(index: number, text: string): void {
        const at = this.positionAtOrBelow(index);
        this.moveTo(at);
        const next = at < this.steps.length ? forward(this.cursorText, this.steps[at]) : undefined;
        const tail = next === undefined ? [] : [reversibleReplacement(text, next)];
        if (this.indices[at] === index) {
            if (at > 0) {
                const previous = backward(this.cursorText, this.steps[at - 1]);
                this.steps[at - 1] = reversibleReplacement(previous, text);
            }
            this.steps.splice(at, tail.length, ...tail);
        } else {
            this.indices.splice(at + 1, 0, index);
            this.steps.splice(
                at,
                tail.length,
                reversibleReplacement(this.cursorText, text),
                ...tail,
            );
            this.cursor = at + 1;
        }
        this.cursorText = text;
    }
}

function forward(text: string, step: Step): string {
    return step ? replaceForward(text, step) : text;
}

function backward(text: string, step: Step): string {
    return step ? replaceBackward(text, step) : text;
}

function stepSize(step: Step): number {
    return step ? replacementSize(step) : 0;
}

import type {
    EditorHistoryStep,
    HostUndoHistoryResetCause,
    ReportedHistoryMoves,
} from "@miragon/bpmn-modeler-shared";
import { normalizeLineEndings } from "@miragon/bpmn-modeler-types/domain";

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
 * as the replacement between it and its stored neighbour, all with the page's
 * line breaks, which the host turns into the document's at a write. The first
 * stored position is the checkpoint, below which nothing is own.
 */
export class OwnEditHistory {
    /** The command-stack positions that hold a text, ascending. */
    private indices: number[];
    /** `steps[i]` turns the text at `indices[i]` into the one at `indices[i + 1]`. */
    private steps: Step[] = [];
    private cursor = 0;
    private cursorText: string;
    private owed?: HostUndoHistoryResetCause;
    /** The budget dropped own steps the page may still hold, which a closed editor then loses. */
    private droppedOwnSteps = false;

    private constructor(text: string, owes?: HostUndoHistoryResetCause) {
        this.indices = [0];
        this.cursorText = normalizeLineEndings(text);
        this.owed = owes;
    }

    /** `owes`: what a history the editor lost before this one still owes the user. */
    static startedAt(text: string, owes?: HostUndoHistoryResetCause): OwnEditHistory {
        return new OwnEditHistory(text, owes);
    }

    /**
     * Replays the moves on the cursor and stores `text` where they end: an
     * execute drops every position above the first one's, an undo below the
     * oldest stored position stores the page's text there, since the page
     * still holds the steps the budget dropped. A text that changed without a
     * move amends the step the cursor is at; one whose moves are unreadable
     * has no known step and sets a checkpoint.
     */
    pageSynced(text: string, moves: ReportedHistoryMoves): void {
        if (moves === "unreadable") {
            this.checkpoint(text);
            return;
        }
        let index = this.indices[this.cursor];
        let keepUpTo = Infinity;
        for (const move of moves) {
            switch (move) {
                case "execute":
                    keepUpTo = Math.min(keepUpTo, index);
                    index += 1;
                    break;
                case "undo":
                    index -= 1;
                    break;
                case "redo":
                    index += 1;
                    break;
            }
        }
        if (keepUpTo < this.indices[0]) {
            this.restartAt(index, text);
            return;
        }
        this.moveTo(this.positionAtOrBelow(Math.min(index, keepUpTo)));
        this.dropAbove(keepUpTo);
        this.store(index, text);
    }

    /** A text the core wrote that is no step of the page's (a merge, an engine version, a new file's scaffold). */
    checkpoint(text: string): void {
        this.restartAt(this.indices[this.cursor], text);
        this.droppedOwnSteps = false;
    }

    /** Someone else changed the document: steps from before it would take that change back. */
    outsideChange(text: string): void {
        if (sameDocumentText(text, this.cursorText)) return;
        if (this.holdsOwnSteps()) this.owed = "outsideChange";
        this.checkpoint(text);
    }

    /** As VS Code restores a closed file's undo stack only on the same text. */
    resumeWith(currentText: string): OwnHistoryResume {
        if (sameDocumentText(currentText, this.cursorText)) {
            // The closed page took the steps the budget dropped with it.
            if (this.droppedOwnSteps) this.owed ??= "editorClosed";
            this.droppedOwnSteps = false;
            return "resumed";
        }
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
        return this.holdsOwnSteps() ? "editorClosed" : this.owed;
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
            size -= this.dropStep(this.steps.shift());
            this.indices.shift();
            this.cursor--;
        }
        while (size > budget && this.cursor < this.steps.length) {
            size -= this.dropStep(this.steps.pop());
            this.indices.pop();
        }
    }

    private dropStep(step: Step): number {
        if (step) this.droppedOwnSteps = true;
        return stepSize(step);
    }

    private holdsOwnSteps(): boolean {
        return this.droppedOwnSteps || this.steps.some((step) => step !== undefined);
    }

    private restartAt(index: number, text: string): void {
        this.indices = [index];
        this.steps = [];
        this.cursor = 0;
        this.cursorText = normalizeLineEndings(text);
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

    private store(index: number, pageText: string): void {
        const text = normalizeLineEndings(pageText);
        if (index < this.indices[0]) {
            this.moveTo(0);
            this.indices.unshift(index);
            this.steps.unshift(reversibleReplacement(text, this.cursorText));
            this.cursorText = text;
            return;
        }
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

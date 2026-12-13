import {
    HOST_REPLY_TIMEOUT_MS,
    type InertLock,
    type UndoHistoryNotice,
} from "@miragon/bpmn-modeler-editor-chrome";
import {
    type BpmnFileQuery,
    type EditorHistoryStep,
    type HistoryMove,
    type OwnHistoryStepUnavailableQuery,
    TakeOwnHistoryStepCommand,
} from "@miragon/bpmn-modeler-shared";

import { OwnHistoryAsks } from "../domain/ownHistoryAsks";
import type { HostChannel } from "../port/hostChannel";

export interface OwnHistoryStepsPorts {
    readonly host: HostChannel;
    readonly notice: Pick<UndoHistoryNotice, "hostFileArrived" | "ownHistoryStepAnswered">;
    /** Keeps the user from editing the page while the host takes a step. */
    readonly hold: InertLock;
    /** Sends every edit the page made, so the host takes the step behind them. */
    readonly flushPendingSync: () => Promise<void>;
    readonly noteHistoryMove: (move: HistoryMove) => void;
    /** After it, a step that got no answer no longer holds the page. */
    readonly answerTimeoutMs?: number;
}

type FileOffer = Pick<BpmnFileQuery, "ownHistory" | "ownHistoryStep">;

/**
 * The page's side of the host's own-edit history, which an undo or redo the
 * page's own stack cannot take asks. While the host takes a step the page
 * holds its edits: one that crossed the host's write would be merged and end
 * the history there.
 */
export class OwnHistorySteps {
    private hostKeepsHistory = false;
    private readonly asks = new OwnHistoryAsks();
    private readonly answerTimers = new Map<number, ReturnType<typeof setTimeout>>();

    constructor(private readonly ports: OwnHistoryStepsPorts) {}

    /** Whether the newest host file offered the host's own-edit history. */
    offered(): boolean {
        return this.hostKeepsHistory;
    }

    /** Before the file's import, which a step the host took must not count as an outside change. */
    hostFileArrived(file: FileOffer): void {
        this.hostKeepsHistory = file.ownHistory === true;
        this.ports.notice.hostFileArrived(file.ownHistoryStep === true);
    }

    /** After the file's import, or after the page decided not to import it. */
    hostFileSettled(file: FileOffer): void {
        if (file.ownHistoryStep === true) this.answered();
    }

    stepUnavailable(query: OwnHistoryStepUnavailableQuery): void {
        this.ports.notice.ownHistoryStepAnswered(query.tells);
        this.answered();
    }

    /** Whether the page still waits for the answer to a step it asked for. */
    stepUnanswered(): boolean {
        return this.asks.holds();
    }

    /** A host that keeps no history gets the wire it had: no moves. */
    noteMove(move: HistoryMove): void {
        if (this.hostKeepsHistory) this.ports.noteHistoryMove(move);
    }

    async ask(step: EditorHistoryStep): Promise<void> {
        this.ports.hold.acquire();
        const ask = this.asks.asked();
        const timeout = setTimeout(() => {
            this.answerTimers.delete(ask);
            this.asks.timedOut(ask);
            this.releaseUnlessHeld();
        }, this.ports.answerTimeoutMs ?? HOST_REPLY_TIMEOUT_MS);
        this.answerTimers.set(ask, timeout);
        await this.ports.flushPendingSync();
        this.ports.host.postMessage(new TakeOwnHistoryStepCommand(step));
    }

    private answered(): void {
        const ask = this.asks.answered();
        const timeout = ask === undefined ? undefined : this.answerTimers.get(ask);
        // An ask that timed out let go of the page then.
        if (ask === undefined || timeout === undefined) return;
        clearTimeout(timeout);
        this.answerTimers.delete(ask);
        this.releaseUnlessHeld();
    }

    private releaseUnlessHeld(): void {
        if (!this.asks.holds()) this.ports.hold.release();
    }
}

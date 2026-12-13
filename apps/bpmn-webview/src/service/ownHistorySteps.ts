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
    private readonly unanswered: ReturnType<typeof setTimeout>[] = [];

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

    /** A host that keeps no history gets the wire it had: no moves. */
    noteMove(move: HistoryMove): void {
        if (this.hostKeepsHistory) this.ports.noteHistoryMove(move);
    }

    async ask(step: EditorHistoryStep): Promise<void> {
        this.ports.hold.acquire();
        this.unanswered.push(
            setTimeout(() => this.answered(), this.ports.answerTimeoutMs ?? HOST_REPLY_TIMEOUT_MS),
        );
        await this.ports.flushPendingSync();
        this.ports.host.postMessage(new TakeOwnHistoryStepCommand(step));
    }

    private answered(): void {
        const oldest = this.unanswered.shift();
        if (oldest === undefined) return;
        clearTimeout(oldest);
        if (this.unanswered.length === 0) this.ports.hold.release();
    }
}

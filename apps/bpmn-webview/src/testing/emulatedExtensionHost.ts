import {
    BpmnFileQuery,
    type EditorHistoryStep,
    EditorHistoryStepQuery,
    LanguageQuery,
    OwnHistoryStepUnavailableQuery,
    type PreviewCommandTable,
    type Query,
    readHistoryMoves,
    type ReportedHistoryMoves,
    routePreviewCommand,
    type SyncDocumentCommand,
    type TakeOwnHistoryStepCommand,
} from "@miragon/bpmn-modeler-shared";
import { detectEngineWithNamespaceFallback, type PageEditLoss } from "@miragon/bpmn-modeler-types";

import { DiffPreview } from "../adapter/out/browserPreview/diffPreview";
import {
    PREVIEW_COMMANDS,
    type PreviewSession,
} from "../adapter/out/browserPreview/previewCommands";
import type { BpmnWebviewCommand, BpmnWebviewHost } from "../port/hostChannel";
import type { WebviewState } from "../port/webviewState";
import { DesignIqSavePolicy } from "./designIqSavePolicy";
import { FlushRoundTrip } from "./flushRoundTrip";
import {
    type CrossingEdits,
    type DocumentSyncOutcome,
    type DropReason,
    HostDocument,
    type HostTextVersion,
} from "./hostDocument";
import type { HostOwnHistory, HostOwnHistoryStep } from "./hostOwnHistory";
import { type DocumentFlushRecord, HostSaveFlush } from "./hostSaveFlush";
import { OrderedDelivery } from "./orderedDelivery";

export interface DocumentSyncRecord {
    readonly outcome: DocumentSyncOutcome;
    readonly documentRevision: number | undefined;
    readonly content: string;
    readonly historyMoves: SyncDocumentCommand["historyMoves"];
    /** `performance.now()` when the host handled the sync. */
    readonly at: number;
}

/** A sync or a save's flush the host dropped, and the document it was dropped against. */
export interface DroppedWebviewWrite {
    readonly via: "sync" | "flush";
    readonly documentRevision: number | undefined;
    readonly content: string;
    readonly hostText: string;
    readonly hostRevision: number;
    readonly reason: DropReason;
    /** The text the write was merged against, when the host kept one. */
    readonly base: string | undefined;
}

export interface MessageLatency {
    readonly hostToWebviewMs: number;
    readonly webviewToHostMs: number;
}

type HostFileOffer = NonNullable<ConstructorParameters<typeof BpmnFileQuery>[4]>;

export interface EmulatedExtensionHostOptions {
    readonly latency?: Partial<MessageLatency>;
    /** Saves as designIQ's VS Code binding does: 300 ms after the last change of a dirty document. */
    readonly designIqSaves?: boolean;
    /** What the host does with a page write made against a replaced revision; `merge` by default. */
    readonly crossingEdits?: CrossingEdits;
    /** The state VS Code kept for the page before, as for a tab shown again. */
    readonly webviewState?: WebviewState;
    /**
     * The core's own-edit history of the document, offered to the page as VS
     * Code's core does. Pass one an earlier host held to play a reopened tab or
     * a rebuilt page; none offers no history, as IntelliJ.
     */
    readonly ownHistory?: HostOwnHistory;
}

/** One undo or redo the page asked the host's own-edit history for, and what the host did. */
export interface OwnHistoryStepRecord {
    readonly step: EditorHistoryStep;
    readonly outcome: HostOwnHistoryStep;
}

// BpmnModelerService.ts:82 with VS Code's default settings; the review stays in the webview.
const VS_CODE_FILE_OFFER: HostFileOffer = {
    defaultMode: "implement",
    locale: "en",
    hostElementIdReview: false,
    modeSwitch: true,
};

/**
 * Plays VS Code's extension host for one BPMN editor: it owns the document and
 * its revision and answers the webview's document commands as the core does,
 * and every other command as the browser preview does. A peer writes into the
 * document through {@link peerWrite}; {@link saveFlush} saves it.
 */
export class EmulatedExtensionHost implements BpmnWebviewHost {
    readonly syncs: DocumentSyncRecord[] = [];
    readonly droppedWrites: DroppedWebviewWrite[] = [];
    readonly receivedCommands: BpmnWebviewCommand[] = [];
    readonly ownHistorySteps: OwnHistoryStepRecord[] = [];

    private webviewState: WebviewState | undefined;
    private readonly document: HostDocument;
    private readonly toWebview: OrderedDelivery;
    private readonly toHost: OrderedDelivery;
    private readonly flushRoundTrip = new FlushRoundTrip((query) => this.sendToWebview(query));
    private readonly saves: HostSaveFlush;
    private readonly designIq: DesignIqSavePolicy | undefined;
    private readonly ownHistory: HostOwnHistory | undefined;
    private readonly commands: PreviewCommandTable<BpmnWebviewCommand, PreviewSession> = {
        ...PREVIEW_COMMANDS,
        GetBpmnFileCommand: () => this.display(),
        SyncDocumentCommand: (sync) => this.applySync(sync),
        DocumentFlushedCommand: (reply) => this.flushRoundTrip.handleReply(reply),
        TakeOwnHistoryStepCommand: (command) => this.takeOwnHistoryStep(command),
    };
    private readonly previewSession: PreviewSession = {
        mode: "modeler",
        search: "",
        diffPreview: new DiffPreview(),
        reply: (query) => {
            if (query) this.sendToWebview(query);
        },
    };
    private closed = false;

    constructor(initialText: string, options: EmulatedExtensionHostOptions = {}) {
        this.webviewState = options.webviewState;
        this.ownHistory = options.ownHistory;
        this.ownHistory?.resumeWith(initialText);
        this.document = new HostDocument(initialText, { crossingEdits: options.crossingEdits });
        this.toWebview = new OrderedDelivery(options.latency?.hostToWebviewMs);
        this.toHost = new OrderedDelivery(options.latency?.webviewToHostMs);
        this.saves = new HostSaveFlush(
            this.document,
            (content, documentRevision, historyMoves) =>
                this.writeFromWebview(content, documentRevision, "flush", historyMoves),
            this.flushRoundTrip,
        );
        this.designIq = options.designIqSaves
            ? new DesignIqSavePolicy(this.document, () => void this.saves.save("designIq"))
            : undefined;
    }

    get text(): string {
        return this.document.text;
    }

    get revision(): number {
        return this.document.revision;
    }

    get isDirty(): boolean {
        return this.document.isDirty;
    }

    /**
     * Every error the webview logged, in order: what VS Code writes to the
     * output channel. A page error the webview did not catch reads
     * "Unhandled error: …" (globalErrorForwarding.ts).
     */
    get loggedErrors(): readonly string[] {
        return this.receivedCommands.flatMap((command) =>
            command.type === "LogErrorCommand" ? [command.message] : [],
        );
    }

    /** Every warning the webview logged, in order: VS Code writes them to the output channel too. */
    get loggedWarnings(): readonly string[] {
        return this.receivedCommands.flatMap((command) =>
            command.type === "LogWarningCommand" ? [command.message] : [],
        );
    }

    /** Every edit the page reported lost, in order: what a host's notice is raised from. */
    get lostEdits(): readonly PageEditLoss[] {
        return this.receivedCommands.flatMap((command) =>
            command.type === "LogWarningCommand" && command.lostEdit ? [command.lostEdit] : [],
        );
    }

    /** Every save's flush, in order. */
    get flushes(): readonly DocumentFlushRecord[] {
        return this.saves.records;
    }

    /** Every text the document held, oldest first. */
    get history(): readonly HostTextVersion[] {
        return this.document.history;
    }

    /** The last text the core keeps for `revision`, which a page write made at it is merged against. */
    textAt(revision: number): string | undefined {
        return this.document.textAt(revision);
    }

    /** Applies to messages sent from now on; those on their way keep their delay. */
    setLatency(latency: Partial<MessageLatency>): void {
        this.toWebview.delayMs = latency.hostToWebviewMs ?? this.toWebview.delayMs;
        this.toHost.delayMs = latency.webviewToHostMs ?? this.toHost.delayMs;
    }

    /** Whether a message is still on its way in either direction. */
    hasMessagesInFlight(): boolean {
        return this.toWebview.hasPending() || this.toHost.hasPending();
    }

    /**
     * An outside change of the document, as a live-sync peer's edit reaches VS
     * Code: the host advances the revision and pushes the new text
     * (`DocumentRenderParticipant.onResolve`, `EditorDocumentSync.read`'s
     * `markHostDocumentUpdated`).
     */
    peerWrite(text: string): void {
        if (!this.document.applyOutsideChange(text)) return;
        this.ownHistory?.outsideChange(text);
        this.display();
        this.designIq?.documentChanged();
    }

    /** A history key or command the host got while the page could not see the key. */
    takeHistoryStep(step: EditorHistoryStep): void {
        this.sendToWebview(new EditorHistoryStepQuery(step));
    }

    /** The user switching the editor's language, which the page re-translates by a re-import. */
    changeLanguage(locale: string): void {
        this.sendToWebview(new LanguageQuery(locale));
    }

    /**
     * VS Code saving the document: our save participant first flushes the page
     * through the delayed channel. Resolves with the flush's record, or
     * `undefined` once the host closed.
     */
    saveFlush(): Promise<DocumentFlushRecord | undefined> {
        return this.saves.save("explicit");
    }

    getState(): WebviewState | undefined {
        return this.webviewState;
    }

    setState(state: WebviewState): void {
        this.webviewState = state;
    }

    updateState(state: Partial<WebviewState>): void {
        this.webviewState = { ...this.webviewState, ...state };
    }

    postMessage(message: BpmnWebviewCommand): void {
        if (this.closed) return;
        const sent = structuredClone(message);
        this.toHost.send(() => this.handle(sent));
    }

    /** Stops both directions, so a torn-down webview reaches no later host. */
    close(): void {
        this.closed = true;
        this.toWebview.clear();
        this.toHost.clear();
        this.saves.close();
        this.designIq?.dispose();
    }

    private handle(command: BpmnWebviewCommand): void {
        this.receivedCommands.push(command);
        routePreviewCommand(this.commands, command, this.previewSession);
    }

    private display(ownHistoryStep = false): void {
        const { text, revision } = this.document;
        // EditorDocumentSync.ownHistoryOffer
        const offer: HostFileOffer = this.ownHistory
            ? { ...VS_CODE_FILE_OFFER, ownHistory: true, ...(ownHistoryStep && { ownHistoryStep }) }
            : VS_CODE_FILE_OFFER;
        this.sendToWebview(
            new BpmnFileQuery(
                text,
                detectEngineWithNamespaceFallback(text),
                "modeler",
                revision,
                offer,
            ),
        );
    }

    /** OwnHistoryStep.run: a forward write at the revision the document holds, then a render. */
    private takeOwnHistoryStep({ step }: TakeOwnHistoryStepCommand): void {
        if (!this.ownHistory) return;
        const outcome = this.ownHistory.requestStep(step, this.document.text);
        this.ownHistorySteps.push({ step, outcome });
        if (outcome.kind === "nothing") {
            this.sendToWebview(new OwnHistoryStepUnavailableQuery(step, outcome.tells));
            return;
        }
        this.document.applyOwnHistoryStep(outcome.text);
        this.ownHistory.stepWritten(outcome.toIndex);
        this.designIq?.documentChanged();
        this.display(true);
    }

    private applySync(sync: SyncDocumentCommand): void {
        const outcome = this.writeFromWebview(
            sync.content,
            sync.documentRevision,
            "sync",
            readHistoryMoves(sync.historyMoves),
        );
        this.syncs.push({
            outcome,
            documentRevision: sync.documentRevision,
            content: sync.content,
            historyMoves: sync.historyMoves,
            at: performance.now(),
        });
    }

    private writeFromWebview(
        content: string,
        documentRevision: number | undefined,
        via: DroppedWebviewWrite["via"],
        historyMoves: ReportedHistoryMoves = [],
    ): DocumentSyncOutcome {
        const textBefore = this.document.text;
        const written = this.document.receiveWebviewWrite(content, documentRevision);
        this.placeOwnText(written.outcome, historyMoves);
        if (written.outcome === "dropped") {
            this.droppedWrites.push({
                via,
                documentRevision,
                content,
                hostText: textBefore,
                hostRevision: this.document.revision,
                reason: written.reason,
                base: written.base,
            });
        }
        // The core pushes the merged text itself: its echo guard keeps the change event from doing it.
        if (written.outcome === "merged") this.display();
        if (this.document.text !== textBefore) this.designIq?.documentChanged();
        return written.outcome;
    }

    /** EditorDocumentSync.sync: a write the document holds is placed, a merge is a checkpoint. */
    private placeOwnText(outcome: DocumentSyncOutcome, historyMoves: ReportedHistoryMoves): void {
        if (!this.ownHistory) return;
        if (outcome === "merged") {
            this.ownHistory.checkpoint(this.document.text);
        } else if (outcome === "accepted") {
            if (historyMoves === "unreadable") this.ownHistory.checkpoint(this.document.text);
            else this.ownHistory.pageSynced(this.document.text, historyMoves);
        }
    }

    private sendToWebview(query: Query): void {
        if (this.closed) return;
        const sent = structuredClone(query);
        this.toWebview.send(() =>
            window.dispatchEvent(new MessageEvent("message", { data: sent })),
        );
    }
}

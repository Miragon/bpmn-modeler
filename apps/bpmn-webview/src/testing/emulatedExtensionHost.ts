import {
    BpmnFileQuery,
    type EditorHistoryStep,
    EditorHistoryStepQuery,
    LanguageQuery,
    type PreviewCommandTable,
    type Query,
    routePreviewCommand,
    type SyncDocumentCommand,
} from "@miragon/bpmn-modeler-shared";
import { detectEngineWithNamespaceFallback, type PageEditLoss } from "@miragon/bpmn-modeler-types";

import { DiffPreview } from "../adapter/out/browserPreview/diffPreview";
import {
    PREVIEW_COMMANDS,
    type PreviewSession,
} from "../adapter/out/browserPreview/previewCommands";
import type { BpmnWebviewCommand, BpmnWebviewHost } from "../port/hostChannel";
import type { WebviewState } from "../port/webviewState";
import type { CoreCrossingEditMerge } from "./coreCrossingEditMerge";
import { DesignIqSavePolicy } from "./designIqSavePolicy";
import { FlushRoundTrip } from "./flushRoundTrip";
import {
    type CrossingEdits,
    type DocumentSyncOutcome,
    type DropReason,
    HostDocument,
    type WebviewWriteVia,
    type HostTextVersion,
} from "./hostDocument";
import { type DocumentFlushRecord, HostSaveFlush } from "./hostSaveFlush";
import { OrderedDelivery } from "./orderedDelivery";

export interface DocumentSyncRecord {
    /** The sync's place among the page's syncs, from 1, in the order the host got them. */
    readonly sequence: number;
    readonly outcome: DocumentSyncOutcome;
    readonly documentRevision: number | undefined;
    readonly content: string;
    /** `performance.now()` when the host handled the sync. */
    readonly at: number;
}

/** A sync or a save's flush the host dropped, and the document it was dropped against. */
export interface DroppedWebviewWrite {
    readonly via: WebviewWriteVia;
    readonly documentRevision: number | undefined;
    readonly content: string;
    readonly hostText: string;
    readonly hostRevision: number;
    readonly reason: DropReason;
    /** The text the write was merged against, when the host kept one. */
    readonly base: string | undefined;
}

/**
 * The field each pushed `BpmnFileQuery` carries here and no host sends yet:
 * the sequence of the last page sync the document held before this text,
 * written as it came or merged (0: none). A page that counts its syncs from 1
 * tells by it which of them the push's text already holds and which the host
 * dropped, so a replay never re-applies a sync a peer has since changed.
 */
export const APPLIED_THROUGH_SYNC_FIELD = "appliedThroughSync";

/** A text the host pushed to the page. */
export interface HostPush {
    readonly revision: number;
    readonly appliedThroughSync: number;
    /** `performance.now()` when the host sent it. */
    readonly at: number;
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
    /** The page reopens a file whose editor closed holding page edits. */
    readonly reopenedWithoutHistory?: boolean;
}

// BpmnModelerService.ts:82 with VS Code's default settings; the review stays in the webview.
const VS_CODE_FILE_OFFER: HostFileOffer = {
    defaultMode: "implement",
    locale: "en",
    hostElementIdReview: false,
    modeSwitch: true,
    reopenedWithoutHistory: false,
};

/**
 * Plays VS Code's extension host for one BPMN editor: it owns the document and
 * its revision and answers the webview's document commands as the core does,
 * and every other command as the browser preview does. A peer writes into the
 * document through {@link peerWrite}; {@link saveFlush} saves it.
 */
export class EmulatedExtensionHost implements BpmnWebviewHost {
    readonly syncs: DocumentSyncRecord[] = [];
    readonly pushes: HostPush[] = [];
    readonly droppedWrites: DroppedWebviewWrite[] = [];
    readonly receivedCommands: BpmnWebviewCommand[] = [];

    private webviewState: WebviewState | undefined;
    private readonly document: HostDocument;
    private readonly toWebview: OrderedDelivery;
    private readonly toHost: OrderedDelivery;
    private readonly flushRoundTrip = new FlushRoundTrip((query) => this.sendToWebview(query));
    private readonly saves: HostSaveFlush;
    private readonly designIq: DesignIqSavePolicy | undefined;
    private readonly commands: PreviewCommandTable<BpmnWebviewCommand, PreviewSession> = {
        ...PREVIEW_COMMANDS,
        GetBpmnFileCommand: () => this.display(),
        SyncDocumentCommand: (sync) => this.applySync(sync),
        DocumentFlushedCommand: (reply) => this.flushRoundTrip.handleReply(reply),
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
    private readonly fileOffer: HostFileOffer;
    private appliedThroughSync = 0;
    private coreMerge: CoreCrossingEditMerge | undefined;
    /** Core merges running and commands queued behind them, as `orderedDocumentDispatch` keeps order. */
    private busy = 0;
    private tail: Promise<void> = Promise.resolve();
    private postedSyncs = 0;
    private verdictFirst = false;
    private pushHeld = false;
    private pageHidden = false;
    private displayedWhileHidden = false;

    constructor(initialText: string, options: EmulatedExtensionHostOptions = {}) {
        this.webviewState = options.webviewState;
        this.fileOffer = {
            ...VS_CODE_FILE_OFFER,
            reopenedWithoutHistory: options.reopenedWithoutHistory ?? false,
        };
        this.document = new HostDocument(initialText, { crossingEdits: options.crossingEdits });
        this.toWebview = new OrderedDelivery(options.latency?.hostToWebviewMs);
        this.toHost = new OrderedDelivery(options.latency?.webviewToHostMs);
        this.saves = new HostSaveFlush(
            this.document,
            (content, documentRevision, baseContent) =>
                this.writeFromWebview(content, documentRevision, "flush", baseContent),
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

    /** The text a page write at `revision` is merged against when it carries none. */
    baseOf(revision: number): string | undefined {
        return this.document.baseOf(revision);
    }

    /** Applies to messages sent from now on; those on their way keep their delay. */
    setLatency(latency: Partial<MessageLatency>): void {
        this.toWebview.delayMs = latency.hostToWebviewMs ?? this.toWebview.delayMs;
        this.toHost.delayMs = latency.webviewToHostMs ?? this.toHost.delayMs;
    }

    /** Whether a message is still on its way in either direction, or waits for a core merge. */
    hasMessagesInFlight(): boolean {
        return (
            this.toWebview.hasPending() || this.toHost.hasPending() || this.busy > 0 || this.pushHeld
        );
    }

    /**
     * Spike #3037, "line merge first, replay on refusal": while a page sync is
     * on its way or being merged, the page gets no new text; once the host has
     * answered every sync, it gets the text the document then holds (the merged
     * one, or the peer's after a refusal). No host sends this answer today: it
     * stands for a page that waits for its syncs' verdict before it imports.
     */
    answerSyncsBeforePushing(on: boolean): void {
        this.verdictFirst = on;
        this.releaseHeldPush();
    }

    /** What the host does with a page sync made against a replaced revision, from now on. */
    setCrossingEdits(mode: CrossingEdits): void {
        this.document.crossingEdits = mode;
    }

    /**
     * Spike #3037: with `merge`, a stale sync goes through the core's own
     * `CrossingEditMerge` and BPMN gate (async, as in VS Code) instead of the
     * emulator's synchronous stand-in; `undefined` restores the stand-in.
     */
    useCoreCrossingEditMerge(
        coreMergeOf: ((document: HostDocument) => CoreCrossingEditMerge) | undefined,
    ): void {
        this.coreMerge = coreMergeOf?.(this.document);
    }

    /**
     * An outside change of the document, as a live-sync peer's edit reaches VS
     * Code: the host advances the revision and pushes the new text
     * (`DocumentRenderParticipant.onResolve`, `EditorDocumentSync.read`'s
     * `markHostDocumentUpdated`).
     */
    peerWrite(text: string): void {
        if (!this.document.applyOutsideChange(text)) return;
        this.display();
        this.designIq?.documentChanged();
    }

    /**
     * VS Code hiding the tab of a page it keeps alive: the core posts each
     * render marked hidden until {@link showPage}.
     */
    hidePage(): void {
        this.pageHidden = true;
    }

    /** The tab shown again: the core posts the newest text unmarked if it sent one while hidden. */
    showPage(): void {
        this.pageHidden = false;
        if (!this.displayedWhileHidden) return;
        this.displayedWhileHidden = false;
        this.display();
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
        if (sent.type === "SyncDocumentCommand") this.postedSyncs++;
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
        if (this.busy === 0) {
            const merging = this.handleNow(command);
            if (merging) this.track(merging);
            return;
        }
        this.track(this.tail.then(() => this.handleNow(command)));
    }

    private track(work: Promise<void>): void {
        this.busy++;
        this.tail = work
            .catch((error: unknown) => console.error("emulated host command failed", error))
            .finally(() => {
                this.busy--;
            });
    }

    private handleNow(command: BpmnWebviewCommand): Promise<void> | undefined {
        this.receivedCommands.push(command);
        if (
            command.type === "SyncDocumentCommand" &&
            this.coreMerge &&
            this.document.crossingEdits === "merge" &&
            !this.document.isRevisionCurrent(command.documentRevision)
        ) {
            return this.applySyncThroughCore(command, this.coreMerge);
        }
        routePreviewCommand(this.commands, command, this.previewSession);
        return undefined;
    }

    private async applySyncThroughCore(
        sync: SyncDocumentCommand,
        coreMerge: CoreCrossingEditMerge,
    ): Promise<void> {
        const sequence = this.syncs.length + 1;
        const previouslyApplied = this.appliedThroughSync;
        this.appliedThroughSync = sequence;
        const textBefore = this.document.text;
        const base = this.document.baseOf(sync.documentRevision ?? 0, sync.baseContent);
        const result = await coreMerge(sync.content, sync.documentRevision, sync.baseContent);
        const outcome: DocumentSyncOutcome =
            result === "merged" || result === "alreadyMerged" ? result : "dropped";
        if (outcome === "dropped") {
            this.appliedThroughSync = previouslyApplied;
            const reason =
                typeof result === "object" && "refusedMerge" in result
                    ? result.refusedMerge
                    : String(result);
            this.droppedWrites.push({
                via: "sync",
                documentRevision: sync.documentRevision,
                content: sync.content,
                hostText: textBefore,
                hostRevision: this.document.revision,
                reason: reason as DropReason,
                base,
            });
        }
        if (outcome === "merged") this.display();
        if (this.document.text !== textBefore) this.designIq?.documentChanged();
        this.syncs.push({
            sequence,
            outcome,
            documentRevision: sync.documentRevision,
            content: sync.content,
            at: performance.now(),
        });
        this.releaseHeldPush();
    }

    private releaseHeldPush(): void {
        if (!this.pushHeld) return;
        if (this.verdictFirst && this.postedSyncs > this.syncs.length) return;
        this.pushHeld = false;
        this.display();
    }

    private display(): void {
        if (this.verdictFirst && this.postedSyncs > this.syncs.length) {
            this.pushHeld = true;
            return;
        }
        const { text, revision } = this.document;
        if (this.pageHidden) this.displayedWhileHidden = true;
        const push = new BpmnFileQuery(
            text,
            detectEngineWithNamespaceFallback(text),
            "modeler",
            revision,
            this.pageHidden ? { ...this.fileOffer, hidden: true } : this.fileOffer,
        );
        this.pushes.push({
            revision,
            appliedThroughSync: this.appliedThroughSync,
            at: performance.now(),
        });
        this.sendToWebview(
            Object.assign(push, { [APPLIED_THROUGH_SYNC_FIELD]: this.appliedThroughSync }),
        );
    }

    private applySync(sync: SyncDocumentCommand): void {
        const sequence = this.syncs.length + 1;
        // Set before the write: a merged write pushes its text from inside it.
        const previouslyApplied = this.appliedThroughSync;
        this.appliedThroughSync = sequence;
        const outcome = this.writeFromWebview(
            sync.content,
            sync.documentRevision,
            "sync",
            sync.baseContent,
        );
        if (outcome === "dropped") this.appliedThroughSync = previouslyApplied;
        this.syncs.push({
            sequence,
            outcome,
            documentRevision: sync.documentRevision,
            content: sync.content,
            at: performance.now(),
        });
        this.releaseHeldPush();
    }

    private writeFromWebview(
        content: string,
        documentRevision: number | undefined,
        via: DroppedWebviewWrite["via"],
        baseContent: string | undefined,
    ): DocumentSyncOutcome {
        const textBefore = this.document.text;
        const written = this.document.receiveWebviewWrite(content, documentRevision, {
            via,
            baseContent,
        });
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

    private sendToWebview(query: Query): void {
        if (this.closed) return;
        const sent = structuredClone(query);
        this.toWebview.send(() =>
            window.dispatchEvent(new MessageEvent("message", { data: sent })),
        );
    }
}

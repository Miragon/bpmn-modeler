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
import { type NoticeAdmission, NoticeFold } from "./noticeFold";
import { OrderedDelivery } from "./orderedDelivery";

export interface DocumentSyncRecord {
    readonly outcome: DocumentSyncOutcome;
    readonly documentRevision: number | undefined;
    readonly content: string;
    /** `performance.now()` when the host handled the sync. */
    readonly at: number;
}

/** A text the page sent for the document, as a sync or in the reply to a save's flush. */
export interface PageWriteRecord extends DocumentSyncRecord {
    readonly via: WebviewWriteVia;
}

/** A page's report of a script, with what the core knew of the page when it reached it. */
export interface ScriptReportRecord {
    readonly content: string | undefined;
    readonly documentRevision: number | undefined;
    readonly pageEditsFrom: number | undefined;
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
    /** How the core's notice took the drop; `documentHolds` when the document already held the write, which it does not report. */
    readonly admission: NoticeAdmission["kind"] | "documentHolds";
}

/** A dropped edit the host's notice reported, or the page's report of an edit it lost. */
export type NoticedLoss =
    | { readonly via: "hostDrop"; readonly write: DroppedWebviewWrite }
    | { readonly via: "pageLoss"; readonly loss: PageEditLoss };

/** A warning the core's `DroppedEditNotices` would show; nobody answers it, so it stays open. */
export interface HostNotice {
    /** `performance.now()` when it showed. */
    readonly at: number;
    readonly losses: readonly NoticedLoss[];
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
    readonly droppedWrites: DroppedWebviewWrite[] = [];
    readonly receivedCommands: BpmnWebviewCommand[] = [];
    readonly scriptReports: ScriptReportRecord[] = [];
    readonly notices: HostNotice[] = [];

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
    private readonly noticeFold = new NoticeFold<NoticedLoss>();
    private noticeTimer: ReturnType<typeof setTimeout> | undefined;
    private readonly fileOffer: HostFileOffer;
    private pageHidden = false;
    private settledSync: string | null = null;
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

    /** Every text the page sent for the document, in the order the host took them. */
    get pageWrites(): readonly PageWriteRecord[] {
        return [
            ...this.syncs.map((sync) => ({ ...sync, via: "sync" as const })),
            ...this.flushes.flatMap(({ outcome, documentRevision, content, at }) =>
                outcome === "none" || content === undefined
                    ? []
                    : [{ outcome, documentRevision, content, at, via: "flush" as const }],
            ),
        ].sort((a, b) => a.at - b.at);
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

    /** Keeps the page's messages from the host until the returned release, which delivers them in order. */
    holdPageWrites(): () => void {
        return this.toHost.hold();
    }

    /** Keeps the host's messages from the page until the returned release, which delivers them in order. */
    holdPushes(): () => void {
        return this.toWebview.hold();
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
        this.toHost.send(() => this.handle(sent));
    }

    /** Stops both directions, so a torn-down webview reaches no later host. */
    close(): void {
        this.closed = true;
        this.toWebview.clear();
        this.toHost.clear();
        this.saves.close();
        this.designIq?.dispose();
        clearTimeout(this.noticeTimer);
    }

    private handle(command: BpmnWebviewCommand): void {
        this.receivedCommands.push(command);
        if (command.type === "UpdateScriptSourceCommand") {
            this.scriptReports.push({
                content: command.content,
                documentRevision: command.documentRevision,
                pageEditsFrom: this.document.pageEditsFrom,
                at: performance.now(),
            });
        }
        if (command.type === "LogWarningCommand" && command.lostEdit) {
            this.notice({ via: "pageLoss", loss: command.lostEdit });
        }
        routePreviewCommand(this.commands, command, this.previewSession);
    }

    // DroppedEditNotices.add and show in libs/modeler-core, on performance.now().
    private notice(loss: NoticedLoss): NoticeAdmission["kind"] {
        const now = performance.now();
        const admission = this.noticeFold.add(loss, now);
        if (admission.kind === "openWindow") {
            this.noticeTimer = setTimeout(() => {
                const opened = this.noticeFold.open(performance.now());
                if (opened) this.notices.push({ at: performance.now(), losses: opened.items });
            }, admission.dueAt - now);
        }
        return admission.kind;
    }

    private display({ repeats = false } = {}): void {
        const { text, revision, mergesCrossingEdits } = this.document;
        if (this.pageHidden && !repeats) this.displayedWhileHidden = true;
        this.sendToWebview(
            new BpmnFileQuery(text, detectEngineWithNamespaceFallback(text), "modeler", revision, {
                ...this.fileOffer,
                hidden: this.pageHidden || undefined,
                settledSync: mergesCrossingEdits ? this.settledSync : undefined,
            }),
        );
    }

    private applySync(sync: SyncDocumentCommand): void {
        // The write decides the sync at once, so whatever it displays already accounts for it.
        this.settledSync = sync.syncId ?? this.settledSync;
        const outcome = this.writeFromWebview(
            sync.content,
            sync.documentRevision,
            "sync",
            sync.baseContent,
        );
        this.syncs.push({
            outcome,
            documentRevision: sync.documentRevision,
            content: sync.content,
            at: performance.now(),
        });
        // BpmnModelerService.sync answers a sync that crossed a change also where it wrote nothing.
        const crossed =
            this.document.mergesCrossingEdits &&
            (sync.documentRevision ?? 0) !== this.document.revision;
        if (outcome !== "merged" && crossed && sync.syncId !== undefined) {
            this.display({ repeats: true });
        }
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
        const drop =
            written.part ?? (written.outcome === "dropped" ? { ...written, content } : undefined);
        if (drop) {
            const dropped: { -readonly [K in keyof DroppedWebviewWrite]: DroppedWebviewWrite[K] } =
                {
                    via,
                    documentRevision,
                    content: drop.content,
                    hostText: textBefore,
                    hostRevision: this.document.revision,
                    reason: drop.reason,
                    base: drop.base,
                    admission: "documentHolds",
                };
            // DroppedEditNotices.watchWrite reports no drop the document already holds.
            if (content !== this.document.text) {
                dropped.admission = this.notice({ via: "hostDrop", write: dropped });
            }
            this.droppedWrites.push(dropped);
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

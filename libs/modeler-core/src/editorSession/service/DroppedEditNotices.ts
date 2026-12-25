import type { PageEditLoss } from "@miragon/bpmn-modeler-types/domain";

import { uriDisplayName } from "../../kernel/domain/workspacePath";
import { ActionNotifierPort, NotifierPort } from "../../kernel/port/hostPorts";
import { DocumentSyncOutcome, EditedElement } from "../domain/documentWrite";
import {
    DroppedEdit,
    droppedPageEdit,
    droppedScriptEdit,
    droppedSyncEdit,
    ScriptLossCause,
} from "../domain/droppedEdit";
import { DroppedEditFold, OpenedNotice } from "../domain/droppedEditFold";
import {
    droppedEditLogLine,
    droppedEditNotice,
    UnwrittenEditSource,
} from "../domain/droppedEditNotice";
import { EditorSessionStore } from "./EditorSessionStore";

/** One write of the page's content the core passes to the document. */
export interface WatchedWrite {
    readonly content: string;
    readonly documentRevision?: number;
    readonly via: UnwrittenEditSource;
}

interface EditorDrops {
    readonly fold: DroppedEditFold;
    timer?: ReturnType<typeof setTimeout>;
}

/**
 * Tells the user when an edit of the page does not reach the host's document:
 * logs each drop and shows one warning per editor for a burst of them, with
 * an action that opens the log. Reporting never waits for the notice and
 * never throws, because it runs inside the editor's sync queue.
 */
export class DroppedEditNotices {
    private readonly editors = new Map<string, EditorDrops>();
    private disposed = false;

    constructor(
        private readonly store: EditorSessionStore,
        private readonly notifier: NotifierPort,
        private readonly actionNotifier: ActionNotifierPort,
    ) {}

    /**
     * Captures the editor session now; the returned function reports the
     * write's outcome. An outcome that lands after the session closed or was
     * replaced reports nothing: the close or reload flush owns that edit.
     */
    watchWrite(editorId: string, write: WatchedWrite): (outcome: DocumentSyncOutcome) => void {
        const session = this.store.captureEditorSession(editorId);
        return (outcome) => {
            try {
                const drop = droppedSyncEdit(outcome, {
                    owesDocument: this.store.owesDocument(editorId),
                });
                if (!drop || !session || !this.store.isCurrentEditorSession(editorId, session)) {
                    return;
                }
                if (this.store.documentMatches(editorId, session, write.content)) return;
                this.notifier.logWarning(
                    droppedEditLogLine(uriDisplayName(editorId), drop.cause, {
                        ...write,
                        hostRevision: this.store.currentHostDocumentRevision(editorId),
                        refusedMerge: drop.refusedMerge,
                        inPart: drop.inPart,
                        editedElements: drop.elements,
                    }),
                );
                this.add(editorId, drop);
            } catch (error) {
                this.logFailure(error);
            }
        };
    }

    /** The page could not export its edit; the page's own log line already says why. */
    reportFailedExport(editorId: string): void {
        this.add(editorId, { cause: "exportFailed" });
    }

    /** The page lost an edit before it reached the host; the page's own log line already says why. */
    reportPageLoss(editorId: string, loss: PageEditLoss): void {
        this.add(editorId, droppedPageEdit(loss));
    }

    /** The core did not write a script tab's edit; its writer already logged why. */
    reportUnwrittenScript(editorId: string, element: EditedElement, cause: ScriptLossCause): void {
        this.add(editorId, droppedScriptEdit(element, cause));
    }

    dispose(): void {
        this.disposed = true;
        for (const { timer } of this.editors.values()) clearTimeout(timer);
        this.editors.clear();
    }

    private add(editorId: string, drop: DroppedEdit): void {
        if (this.disposed) return;
        let drops = this.editors.get(editorId);
        if (!drops) {
            drops = { fold: new DroppedEditFold() };
            this.editors.set(editorId, drops);
        }
        const now = Date.now();
        const admission = drops.fold.add(drop, now);
        if (admission.kind === "openWindow") {
            const editorDrops = drops;
            editorDrops.timer = setTimeout(
                () => this.show(editorId, editorDrops),
                admission.dueAt - now,
            );
        }
    }

    private show(editorId: string, drops: EditorDrops): void {
        drops.timer = undefined;
        const opened = drops.fold.open(Date.now());
        if (opened) void this.offer(editorId, drops, opened);
    }

    private async offer(editorId: string, drops: EditorDrops, opened: OpenedNotice): Promise<void> {
        try {
            const choice = await this.actionNotifier.offer(
                droppedEditNotice(uriDisplayName(editorId), opened.drops),
            );
            if (choice === "showLog") this.notifier.openLoggingConsole();
        } catch (error) {
            this.logFailure(error);
        } finally {
            drops.fold.close(opened.noticeId);
            if (drops.fold.isIdle() && this.editors.get(editorId) === drops) {
                this.editors.delete(editorId);
            }
        }
    }

    private logFailure(error: unknown): void {
        this.notifier.logError(error instanceof Error ? error : new Error(String(error)));
    }
}

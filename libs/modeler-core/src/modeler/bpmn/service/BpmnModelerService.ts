import { BpmnFileQuery, NewModelEngineDismissedQuery } from "@miragon/bpmn-modeler-shared";

import {
    DocumentSyncOutcome,
    mergedIntoDocument,
} from "../../../editorSession/domain/documentWrite";
import { ClosedEditorHistories } from "../../../editorSession/domain/closedEditorHistories";
import { CrossingEditPorts } from "../../../editorSession/port/CrossingEditDocumentRules";
import {
    CurrentTextRewrite,
    CurrentTextWriteResult,
} from "../../../editorSession/port/CurrentTextWriter";
import { UserCancelledError } from "../../../kernel/domain/errors";
import { BpmnDocument } from "../../../kernel/domain/BpmnDocument";
import {
    NotifierPort,
    PickerPort,
    SettingsPort,
    StatusBarPort,
} from "../../../kernel/port/hostPorts";
import { EditorSessionDocuments } from "../../../editorSession/service/EditorSessionDocuments";
import { newModelEnginePrompt } from "../../../kernel/domain/newModelEngine";
import { updateStatusSlot } from "../../../kernel/service/updateStatusSlot";
import { EditorDocumentSync } from "../../../editorSession/service/EditorDocumentSync";
import {
    DocumentRenderPost,
    EditorSessionStore,
} from "../../../editorSession/service/EditorSessionStore";
import { HiddenPageParking } from "../../../editorSession/service/HiddenPageParking";
import { ModelerDocumentSync } from "../../../editorSession/service/ModelerDocumentSync";
import { engineVersionStatusView } from "../domain/engineVersionStatusView";
import { BpmnEngineVersionChange } from "./BpmnEngineVersionChange";
import { CoreTextWrite } from "./CoreTextWrite";

export interface BpmnModelerServiceOptions {
    readonly hostElementIdReview?: boolean;
    /** `false`: the host offers no View / Design / Implement switch. Absent: it offers one. */
    readonly modeSwitch?: boolean;
    /**
     * Given where the core counts the document's revisions: a page edit that
     * crossed an outside change is merged, and the engine version write
     * advances the revision. Absent: the edit is dropped.
     */
    readonly crossingEdits?: CrossingEditPorts;
    /**
     * Given where a page's undo history ends with its editor: an editor
     * reopened after one of its file closed holding page edits tells its page,
     * which says so when an undo then finds nothing.
     */
    readonly closedHistories?: ClosedEditorHistories;
    /**
     * Given where the core writes a script-tab edit no page takes: a heavy page
     * kept hidden is parked instead of importing. Absent: it keeps importing.
     */
    readonly hiddenPages?: Pick<ModelerDocumentSync, "flushes" | "pendingEdits">;
}

/**
 * Displays, initialises and syncs BPMN documents on top of the shared
 * {@link EditorDocumentSync}; adds the engine choice for an empty file and the
 * engine-version status.
 */
export class BpmnModelerService {
    private readonly documents: EditorDocumentSync;
    private readonly coreWrite: CoreTextWrite;
    private readonly engineVersion: BpmnEngineVersionChange;
    private readonly parking?: HiddenPageParking;

    constructor(
        private readonly editorStore: EditorSessionStore,
        document: EditorSessionDocuments,
        private readonly picker: PickerPort,
        private readonly statusBar: StatusBarPort,
        private readonly notifier: NotifierPort,
        private readonly settings: SettingsPort,
        private readonly options: BpmnModelerServiceOptions = {},
    ) {
        this.documents = new EditorDocumentSync(
            editorStore,
            document,
            options.crossingEdits,
            options.closedHistories,
        );
        this.coreWrite = new CoreTextWrite(editorStore, this.documents, (editorId) =>
            this.display(editorId),
        );
        this.engineVersion = new BpmnEngineVersionChange(
            editorStore,
            this.documents,
            this.coreWrite,
            picker,
            notifier,
            {
                display: (editorId) => this.display(editorId),
                failed: (error) => this.handleError(error),
            },
            options.crossingEdits ? "currentText" : "behindPage",
        );
        if (options.hiddenPages) {
            this.parking = new HiddenPageParking(
                editorStore,
                options.hiddenPages.pendingEdits,
                options.hiddenPages.flushes,
                (editorId) => this.render(editorId, false, { parks: false }),
                notifier,
            );
        }
    }

    registerSession(editorId: string): void {
        this.documents.register(editorId);
    }

    disposeSession(editorId: string): void {
        this.documents.dispose(editorId);
    }

    display(editorId: string, hostUpdated = false): Promise<boolean> {
        return this.render(editorId, hostUpdated, { parks: this.parking !== undefined });
    }

    private async render(
        editorId: string,
        hostUpdated: boolean,
        { parks, repeats }: Pick<DocumentRenderPost, "parks" | "repeats">,
    ): Promise<boolean> {
        const session = this.editorStore.captureEditorSession(editorId);
        try {
            const snapshot = this.documents.read(editorId, hostUpdated);
            if (!snapshot) return false;
            let doc = new BpmnDocument(snapshot.content);

            // An emptied document is posted as it is: the page shows it read-only.
            if (this.documents.isNewFile(editorId, snapshot.content)) {
                const xml = await this.documents.initializeEmpty(editorId, snapshot, async () => {
                    const engine = await this.picker.choose(newModelEnginePrompt());
                    if (engine === undefined) {
                        throw new UserCancelledError();
                    }
                    return BpmnDocument.forNewModel(engine).xml;
                });
                if (xml === undefined) return false;
                doc = new BpmnDocument(xml);
            }

            try {
                // Untagged models are first-class: `detectEngine` returns
                // `undefined` rather than throwing, and the webview routes to
                // Design. The default mode seeds the editor's initial surface.
                const engine = doc.detectEngine();
                const outcome = await this.editorStore.postDocumentRender(
                    editorId,
                    ({ hidden }) =>
                        new BpmnFileQuery(doc.xml, engine, "modeler", snapshot.revision, {
                            defaultMode: this.settings.getDefaultMode(),
                            locale: this.settings.getLanguage(),
                            hostElementIdReview: this.options.hostElementIdReview ?? false,
                            modeSwitch: this.options.modeSwitch ?? true,
                            reopenedWithoutHistory: this.documents.reopenedWithoutHistory(editorId),
                            hidden: hidden || undefined,
                            settledSync: snapshot.settledSync,
                        }),
                    { revision: snapshot.revision, parks, repeats },
                );
                if (outcome === "parked") {
                    void this.parking?.park(editorId);
                    return false;
                }
                if (outcome === "unloaded") {
                    return false;
                }

                if (session) this.showEngineVersionIfFocused(editorId, session, doc);
                return outcome === "sent";
            } catch (error) {
                return this.handleError(error as Error);
            }
        } catch (error) {
            if (error instanceof UserCancelledError) {
                return this.reportNewModelEngineDismissed(editorId);
            }
            return this.handleError(error as Error);
        }
    }

    /** The page has no diagram to show; it offers to ask again by requesting the file. */
    private async reportNewModelEngineDismissed(editorId: string): Promise<false> {
        try {
            await this.editorStore.postUnlessUnloaded(
                editorId,
                new NewModelEngineDismissedQuery(this.settings.getLanguage()),
            );
        } catch (error) {
            this.handleError(error as Error);
        }
        return false;
    }

    async sync(
        editorId: string,
        content: string,
        documentRevision?: number,
        baseContent?: string,
        syncId?: string,
    ): Promise<DocumentSyncOutcome> {
        const session = this.editorStore.captureEditorSession(editorId);
        let outcome: DocumentSyncOutcome;
        try {
            outcome = await this.documents.sync(
                editorId,
                content,
                documentRevision,
                baseContent,
                syncId,
            );
        } catch (error) {
            outcome = this.handleSyncError(error as Error);
        }
        if (mergedIntoDocument(outcome)) {
            // The core's own write is an echo it does not render, so it pushes the merged text.
            await this.display(editorId);
        } else if (
            syncId !== undefined &&
            session &&
            this.editorStore.isCurrentEditorSession(editorId, session) &&
            this.documents.crossed(editorId, documentRevision)
        ) {
            // Whoever changed the document posted this text: no reason to park the page, which ends its undo history.
            await this.render(editorId, false, { parks: false, repeats: true });
        }
        return outcome;
    }

    /** Only where the core counts the revisions: the write advances them. */
    rewriteCurrentText<T>(
        editorId: string,
        rewrite: (text: string) => Promise<CurrentTextRewrite<T>>,
    ): Promise<CurrentTextWriteResult<T>> {
        return this.coreWrite.rewrite(editorId, rewrite);
    }

    changeEngineVersion(editorId: string): Promise<boolean> {
        return this.engineVersion.change(editorId);
    }

    // Every editor shares the engine item: a background render (external edit, split
    // view) or a command run while a text editor is focused must not write it, and
    // the editor can also close or be replaced mid-post. The render claims the item
    // itself because it can land before the session's participants have run.
    private showEngineVersionIfFocused(editorId: string, session: object, doc: BpmnDocument): void {
        if (!this.editorStore.claimStatusSlot("engineVersion", editorId, session)) return;
        updateStatusSlot(
            this.statusBar,
            "engineVersion",
            engineVersionStatusView(doc.engineVersionStatus()),
        );
    }

    private handleError(error: Error): boolean {
        this.notifier.notifyError(
            "A problem occurred while trying to display the BPMN Modeler.",
            error,
        );
        return false;
    }

    private handleSyncError(error: Error): DocumentSyncOutcome {
        this.notifier.notifyError("A problem occurred while trying to sync the BPMN file.", error);
        return "failed";
    }
}

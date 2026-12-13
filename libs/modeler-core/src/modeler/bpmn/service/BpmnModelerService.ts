import {
    BpmnFileQuery,
    type EditorHistoryStep,
    type HistoryMove,
    NewModelEngineDismissedQuery,
    OwnHistoryStepUnavailableQuery,
} from "@miragon/bpmn-modeler-shared";

import {
    DocumentSyncOutcome,
    mergedIntoDocument,
} from "../../../editorSession/domain/documentWrite";
import { CrossingEditDocumentRules } from "../../../editorSession/port/CrossingEditDocumentRules";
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
import { EditorSessionStore } from "../../../editorSession/service/EditorSessionStore";
import { OwnEditHistories } from "../../../editorSession/service/OwnEditHistories";
import { engineVersionStatusView } from "../domain/engineVersionStatusView";
import { BpmnEngineVersionChange } from "./BpmnEngineVersionChange";

export interface BpmnModelerServiceOptions {
    readonly hostElementIdReview?: boolean;
    /** `false`: the host offers no View / Design / Implement switch. Absent: it offers one. */
    readonly modeSwitch?: boolean;
    /**
     * Given where the core counts the document's revisions: a page edit that
     * crossed an outside change is merged, and the engine version write
     * advances the revision. Absent: the edit is dropped, and the version
     * write leaves no base at its revision.
     */
    readonly crossingEdits?: CrossingEditDocumentRules;
    /**
     * Given where the core counts the document's revisions, as the merge: an
     * undo or redo the page's own stack cannot take is taken in the core's
     * history of the page's own edits, also after its tab was closed.
     */
    readonly ownEditHistories?: OwnEditHistories;
}

/** What a render says about the text it posts. */
export interface BpmnRender {
    /** The text is a step of the core's own-edit history, which the page must not read as an outside change. */
    readonly ownHistoryStep?: boolean;
}

/**
 * Displays, initialises and syncs BPMN documents on top of the shared
 * {@link EditorDocumentSync}; adds the engine choice for an empty file and the
 * engine-version status.
 */
export class BpmnModelerService {
    private readonly documents: EditorDocumentSync;
    private readonly engineVersion: BpmnEngineVersionChange;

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
            options.ownEditHistories,
        );
        this.engineVersion = new BpmnEngineVersionChange(
            editorStore,
            this.documents,
            picker,
            notifier,
            {
                display: (editorId) => this.display(editorId),
                failed: (error) => this.handleError(error),
            },
            options.crossingEdits ? "currentText" : "behindPage",
        );
    }

    keepsOwnHistory(): boolean {
        return this.documents.keepsOwnHistory();
    }

    registerSession(editorId: string): void {
        this.documents.register(editorId);
    }

    private hostOffer(render: BpmnRender): ConstructorParameters<typeof BpmnFileQuery>[4] {
        return {
            defaultMode: this.settings.getDefaultMode(),
            locale: this.settings.getLanguage(),
            hostElementIdReview: this.options.hostElementIdReview ?? false,
            modeSwitch: this.options.modeSwitch ?? true,
            ...(this.documents.keepsOwnHistory() && { ownHistory: true }),
            ...(render.ownHistoryStep && { ownHistoryStep: true }),
        };
    }

    disposeSession(editorId: string): void {
        this.documents.dispose(editorId);
    }

    async display(
        editorId: string,
        hostUpdated = false,
        render: BpmnRender = {},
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
                    new BpmnFileQuery(
                        doc.xml,
                        engine,
                        "modeler",
                        snapshot.revision,
                        this.hostOffer(render),
                    ),
                );
                if (outcome === "unloaded" || outcome === "owed") {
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
        historyMoves?: readonly HistoryMove[],
    ): Promise<DocumentSyncOutcome> {
        try {
            const outcome = await this.documents.sync(
                editorId,
                content,
                documentRevision,
                historyMoves,
            );
            // The core's own write is an echo it does not render, so it pushes the merged text.
            if (mergedIntoDocument(outcome)) await this.display(editorId);
            return outcome;
        } catch (error) {
            return this.handleSyncError(error as Error);
        }
    }

    /**
     * Takes an undo or redo the page's own stack could not take in the core's
     * own-edit history, behind the syncs the page sent before asking, and
     * renders the text or tells the page there was none.
     */
    async takeOwnHistoryStep(editorId: string, step: EditorHistoryStep): Promise<void> {
        try {
            await this.editorStore.runInEditorQueue(editorId, async () => {
                const outcome = await this.documents.takeOwnHistoryStep(editorId, step);
                if (outcome.kind === "taken") {
                    await this.display(editorId, false, { ownHistoryStep: true });
                    return;
                }
                await this.editorStore.postUnlessUnloaded(
                    editorId,
                    new OwnHistoryStepUnavailableQuery(step, outcome.tells),
                );
            });
        } catch (error) {
            this.handleSyncError(error as Error);
        }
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

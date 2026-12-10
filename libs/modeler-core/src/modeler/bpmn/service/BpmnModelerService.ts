import { BpmnFileQuery, NewModelEngineDismissedQuery } from "@miragon/bpmn-modeler-shared";

import {
    DocumentSyncOutcome,
    documentHoldsWrite,
    mergedIntoDocument,
    sameDocumentText,
} from "../../../editorSession/domain/documentWrite";
import { CrossingEditDocumentRules } from "../../../editorSession/port/CrossingEditDocumentRules";
import { UserCancelledError } from "../../../kernel/domain/errors";
import { engineVersionPrompt } from "../../../kernel/domain/engineVersions";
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
import { engineVersionStatusView } from "../domain/engineVersionStatusView";

const VERSION_NOT_CHANGED =
    "The diagram changed while you picked a version, so its engine version was not changed. Try again.";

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
}

/**
 * Displays, initialises and syncs BPMN documents on top of the shared
 * {@link EditorDocumentSync}; adds the engine choice for an empty file and the
 * engine-version status.
 */
export class BpmnModelerService {
    private readonly documents: EditorDocumentSync;

    constructor(
        private readonly editorStore: EditorSessionStore,
        document: EditorSessionDocuments,
        private readonly picker: PickerPort,
        private readonly statusBar: StatusBarPort,
        private readonly notifier: NotifierPort,
        private readonly settings: SettingsPort,
        private readonly options: BpmnModelerServiceOptions = {},
    ) {
        this.documents = new EditorDocumentSync(editorStore, document, options.crossingEdits);
    }

    registerSession(editorId: string): void {
        this.documents.register(editorId);
    }

    disposeSession(editorId: string): void {
        this.documents.dispose(editorId);
    }

    async display(editorId: string, hostUpdated = false): Promise<boolean> {
        const session = this.editorStore.captureEditorSession(editorId);
        try {
            const snapshot = this.documents.read(editorId, hostUpdated);
            if (!snapshot) return false;
            let doc = new BpmnDocument(snapshot.content);

            if (doc.isEmpty()) {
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
                const outcome = await this.editorStore.postUnlessHidden(
                    editorId,
                    new BpmnFileQuery(doc.xml, engine, "modeler", snapshot.revision, {
                        defaultMode: this.settings.getDefaultMode(),
                        locale: this.settings.getLanguage(),
                        hostElementIdReview: this.options.hostElementIdReview ?? false,
                        modeSwitch: this.options.modeSwitch ?? true,
                    }),
                );
                if (outcome === "hidden") {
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
            await this.editorStore.postUnlessHidden(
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
    ): Promise<DocumentSyncOutcome> {
        try {
            const outcome = await this.documents.sync(editorId, content, documentRevision);
            // The core's own write is an echo it does not render, so it pushes the merged text.
            if (mergedIntoDocument(outcome)) await this.display(editorId);
            return outcome;
        } catch (error) {
            return this.handleSyncError(error as Error);
        }
    }

    async changeEngineVersion(editorId: string): Promise<boolean> {
        return this.options.crossingEdits
            ? this.changeCurrentEngineVersion(editorId)
            : this.changeEngineVersionBehindPage(editorId);
    }

    /**
     * Migrates the text the document holds once the version is picked, in the
     * editor queue, and advances the revision: a page edit made on the text
     * before it is merged into the new version instead of written over it.
     */
    private async changeCurrentEngineVersion(editorId: string): Promise<boolean> {
        try {
            const session = this.editorStore.captureEditorSession(editorId);
            const platform = new BpmnDocument(
                this.documents.snapshot(editorId).content,
            ).detectEngine();
            if (!platform) {
                this.notifier.showInfo(
                    "This diagram has no execution platform, so there is no engine version to change.",
                );
                return false;
            }
            const newVersion = await this.picker.choose(engineVersionPrompt(platform));
            if (newVersion === undefined || !session) return false;
            const changed = await this.editorStore.runInEditorQueue(editorId, async () => {
                if (!this.editorStore.isCurrentEditorSession(editorId, session)) return false;
                const current = this.documents.snapshot(editorId);
                const doc = new BpmnDocument(current.content);
                if (doc.detectEngine() !== platform) {
                    this.reportVersionNotChanged(editorId);
                    return false;
                }
                const migration = doc.migratedTo(platform, newVersion);
                if (migration.kind === "unchanged") return false;
                const xml = migration.document.xml;
                if (
                    !documentHoldsWrite(await this.documents.write(editorId, xml, current.revision))
                ) {
                    this.reportVersionNotChanged(editorId);
                    return false;
                }
                // An outside change during the write advanced the revision and re-renders.
                if (
                    !current.isCurrent() ||
                    !sameDocumentText(this.documents.snapshot(editorId).content, xml)
                ) {
                    return false;
                }
                this.editorStore.markHostDocumentUpdated(editorId);
                return this.display(editorId);
            });
            return changed ?? false;
        } catch (error) {
            return this.handleError(error as Error);
        }
    }

    private async changeEngineVersionBehindPage(editorId: string): Promise<boolean> {
        try {
            const snapshot = this.documents.snapshot(editorId);
            const doc = new BpmnDocument(snapshot.content);
            const platform = doc.detectEngine();
            if (!platform) {
                this.notifier.showInfo(
                    "This diagram has no execution platform, so there is no engine version to change.",
                );
                return false;
            }
            const newVersion = await this.picker.choose(engineVersionPrompt(platform));
            if (newVersion === undefined) {
                return false;
            }
            if (!snapshot.isCurrent()) {
                this.reportVersionNotChanged(editorId);
                return false;
            }

            const migration = doc.migratedTo(platform, newVersion);
            if (migration.kind === "unchanged") {
                return false;
            }
            if (
                !(await this.documents.writeBehindPage(
                    editorId,
                    migration.document.xml,
                    snapshot.revision,
                ))
            ) {
                this.reportVersionNotChanged(editorId);
                return false;
            }
            // Written: the change that made the snapshot stale re-renders the editor.
            if (!snapshot.isCurrent()) {
                return false;
            }

            return await this.display(editorId);
        } catch (error) {
            return this.handleError(error as Error);
        }
    }

    // A closed editor leaves nothing to try again.
    private reportVersionNotChanged(editorId: string): void {
        if (this.editorStore.hasEditor(editorId)) {
            this.notifier.showInfo(VERSION_NOT_CHANGED);
        }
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

import type { Engine } from "@miragon/bpmn-modeler-types/domain";

import { documentHoldsWrite } from "../../../editorSession/domain/documentWrite";
import {
    DocumentSnapshot,
    EditorDocumentSync,
} from "../../../editorSession/service/EditorDocumentSync";
import { EditorSessionStore } from "../../../editorSession/service/EditorSessionStore";
import { BpmnDocument } from "../../../kernel/domain/BpmnDocument";
import { engineVersionPrompt } from "../../../kernel/domain/engineVersions";
import { NotifierPort, PickerPort } from "../../../kernel/port/hostPorts";
import { CoreTextWrite } from "./CoreTextWrite";

const VERSION_NOT_CHANGED =
    "The diagram changed while you picked a version, so its engine version was not changed. Try again.";

/** How the version write meets a page edit made while the user picked the version. */
export type EngineVersionWrite = "currentText" | "behindPage";

/** Callbacks into the BPMN modeler service that runs the change. */
export interface EngineVersionChangeHost {
    display(editorId: string): Promise<boolean>;
    failed(error: Error): boolean;
}

/** Changes the engine version a BPMN diagram is tagged with, after the user picked it. */
export class BpmnEngineVersionChange {
    constructor(
        private readonly editorStore: EditorSessionStore,
        private readonly documents: EditorDocumentSync,
        private readonly coreWrite: CoreTextWrite,
        private readonly picker: PickerPort,
        private readonly notifier: NotifierPort,
        private readonly host: EngineVersionChangeHost,
        private readonly write: EngineVersionWrite,
    ) {}

    async change(editorId: string): Promise<boolean> {
        try {
            const session = this.editorStore.captureEditorSession(editorId);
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
            if (newVersion === undefined) return false;
            if (this.write === "behindPage") {
                return await this.writeBehindPage(editorId, snapshot, platform, newVersion);
            }
            if (!session || !this.editorStore.isCurrentEditorSession(editorId, session)) {
                return false;
            }
            const changed = await this.editorStore.runInEditorQueue(editorId, () =>
                this.writeCurrentText(editorId, session, platform, newVersion),
            );
            return changed ?? false;
        } catch (error) {
            return this.host.failed(error as Error);
        }
    }

    /**
     * Migrates the text the document holds once the version is picked, in the
     * editor queue, and advances the revision: a page edit made on the text
     * before it is merged into the new version instead of written over it.
     */
    private async writeCurrentText(
        editorId: string,
        session: object,
        platform: Engine,
        newVersion: string,
    ): Promise<boolean> {
        if (!this.editorStore.isCurrentEditorSession(editorId, session)) return false;
        const current = this.documents.snapshot(editorId);
        const doc = new BpmnDocument(current.content);
        if (doc.detectEngine() !== platform) {
            this.reportVersionNotChanged(editorId);
            return false;
        }
        const migration = doc.migratedTo(platform, newVersion);
        if (migration.kind === "unchanged") return false;
        const written = await this.coreWrite.writeOver(editorId, current, migration.document.xml);
        if (written === "refused") {
            this.reportVersionNotChanged(editorId);
            return false;
        }
        // An outside change during the write advanced the revision and re-renders.
        if (written === "overtaken") return false;
        return this.host.display(editorId);
    }

    /**
     * Migrates the text the document holds once the version is picked: the
     * page's own sync keeps the revision, so a page edit synced while the
     * picker was open is in that text, not in the snapshot taken before it.
     */
    private async writeBehindPage(
        editorId: string,
        snapshot: DocumentSnapshot,
        platform: Engine,
        newVersion: string,
    ): Promise<boolean> {
        if (!snapshot.isCurrent()) {
            this.reportVersionNotChanged(editorId);
            return false;
        }
        const doc = new BpmnDocument(this.documents.snapshot(editorId).content);
        if (doc.detectEngine() !== platform) {
            this.reportVersionNotChanged(editorId);
            return false;
        }
        const migration = doc.migratedTo(platform, newVersion);
        if (migration.kind === "unchanged") return false;
        if (
            !documentHoldsWrite(
                await this.documents.write(editorId, migration.document.xml, snapshot.revision),
            )
        ) {
            this.reportVersionNotChanged(editorId);
            return false;
        }
        // Written: the change that made the snapshot stale re-renders the editor.
        if (!snapshot.isCurrent()) return false;
        return this.host.display(editorId);
    }

    // A closed editor leaves nothing to try again.
    private reportVersionNotChanged(editorId: string): void {
        if (this.editorStore.hasEditor(editorId)) {
            this.notifier.showInfo(VERSION_NOT_CHANGED);
        }
    }
}

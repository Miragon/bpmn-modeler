import { LanguageQuery, Query } from "@miragon/bpmn-modeler-shared";
import { diffOriginSupports } from "@miragon/bpmn-modeler-types";

import { NotifierPort, SettingsPort } from "../../kernel/port/hostPorts";
import {
    type DiffPaneImport,
    documentChanged,
    fileRequested,
    readyReported,
} from "../domain/diffPaneImport";
import { OwedPaneFile } from "../domain/owedPaneFile";
import { DiffPaneHandle } from "../port/DiffPaneHandle";
import { DiffPaneStore } from "./DiffPaneStore";
import { DiffSession } from "./DiffSession";

/** A session whose two panes both report ready. */
export interface ArmedDiff {
    readonly session: DiffSession;
    readonly before: DiffPaneHandle;
    readonly after: DiffPaneHandle;
}

/** The format's query that sends a pane `text` to import. */
export type FileQueryOf = (handle: DiffPaneHandle, text: string) => Query;

/**
 * What every diff format does with its panes, whatever it compares: sends a
 * pane its file, marks it ready and tells the format once both are, sends a
 * pane its file again when its document changed, relays a pane's message to
 * its partner, and keeps each pane's locale current.
 *
 * A file for a pane kept alive behind another tab waits until it is shown
 * ({@link OwedPaneFile}). A post to a pane torn down while hidden, or gone,
 * is dropped with an info log line: the pane asks again on its next resolve.
 */
export class DiffPaneRelay {
    private readonly imports = new WeakMap<DiffPaneHandle, DiffPaneImport>();
    private readonly owedFiles = new WeakMap<DiffPaneHandle, OwedPaneFile>();

    constructor(
        private readonly notifier: NotifierPort,
        private readonly settings: SettingsPort,
        private readonly store: DiffPaneStore,
        private readonly fileQueryOf: FileQueryOf,
    ) {}

    /** Answers the pane's file request with its document's text as it is now; a failure is logged. */
    sendFile(handle: DiffPaneHandle): Promise<void> {
        return this.send(handle, () => fileRequested(handle.getText()));
    }

    /**
     * Marks the pane ready and sends it the locale; returns the panes once both
     * are ready. A pane that imported a text its document no longer holds is
     * sent its file again instead of a diff, so no diff marks the wrong file.
     */
    async markReady(handle: DiffPaneHandle): Promise<ArmedDiff | undefined> {
        const step = readyReported(
            this.imports.get(handle),
            handle.getText(),
            this.followsChanges(handle),
        );
        if (step.kind === "sendFile") {
            await this.send(handle, () => step.next);
            return undefined;
        }
        if (step.next) this.imports.set(handle, step.next);
        else this.imports.delete(handle);
        handle.setReady();
        await this.sendLanguage(handle);

        return this.armedOf(handle);
    }

    /** Sends the changed document at `uri` again to each pane that shows it and takes files, to import and compare anew. */
    async followFileChange(uri: string): Promise<void> {
        const panes = [...this.store.allSessions()]
            .flatMap((session) => session.attachedPanes())
            .filter((handle) => handle.uri === uri);
        for (const handle of panes) {
            const step = documentChanged(
                this.imports.get(handle),
                handle.getText(),
                this.followsChanges(handle),
            );
            if (step.kind === "sendFile") await this.send(handle, () => step.next);
        }
    }

    /** The pane's session with both of its panes, once both are attached and ready. */
    armedOf(handle: DiffPaneHandle): ArmedDiff | undefined {
        const session = this.store.sessionOf(handle);
        const panes = session?.armedPanes();
        return session && panes ? { session, ...panes } : undefined;
    }

    private followsChanges(handle: DiffPaneHandle): boolean {
        const session = this.store.sessionOf(handle);
        return session !== undefined && diffOriginSupports(session.origin, "followsFileChanges");
    }

    private async send(handle: DiffPaneHandle, importOf: () => DiffPaneImport): Promise<void> {
        try {
            const paneImport = importOf();
            if (this.oweWhileHidden(handle, paneImport)) return;
            this.imports.set(handle, paneImport);
            await handle.postMessage(this.fileQueryOf(handle, paneImport.sentText));
        } catch (error) {
            this.notifier.logError(error as Error);
        }
    }

    private oweWhileHidden(handle: DiffPaneHandle, paneImport: DiffPaneImport): boolean {
        const owedFile = this.owedFiles.get(handle) ?? new OwedPaneFile();
        if (owedFile.send(paneImport, handle.pageVisibility?.current()) === "post") return false;
        if (!this.owedFiles.has(handle)) this.sendWhenShown(handle, owedFile);
        return true;
    }

    private sendWhenShown(handle: DiffPaneHandle, owedFile: OwedPaneFile): void {
        this.owedFiles.set(handle, owedFile);
        const subscription = handle.pageVisibility?.onDidChange((page) => {
            const step = owedFile.pageChanged(page, this.imports.get(handle), handle.getText());
            if (!step) return;
            subscription?.dispose();
            this.owedFiles.delete(handle);
            if (step.kind === "sendFile") void this.send(handle, () => step.next);
        });
    }

    /** Re-posts the current locale to every ready pane of every session. */
    rebroadcastLanguage(): void {
        for (const session of this.store.allSessions()) {
            for (const handle of session.attachedPanes()) {
                if (handle.isReady()) {
                    void this.sendLanguage(handle);
                }
            }
        }
    }

    /** Posts the query to the pane's partner, if it has one. */
    async toPartner(handle: DiffPaneHandle, query: Query, name: string): Promise<void> {
        const partner = this.store.sessionOf(handle)?.partnerOf(handle);
        if (partner) {
            await this.post(partner, query, name);
        }
    }

    async post(handle: DiffPaneHandle, query: Query, name: string): Promise<void> {
        try {
            await handle.postMessage(query);
        } catch (error) {
            this.notifier.logInfo(`${name} dropped: ${(error as Error).message}`);
        }
    }

    private sendLanguage(handle: DiffPaneHandle): Promise<void> {
        return this.post(handle, new LanguageQuery(this.settings.getLanguage()), "setLanguage");
    }
}

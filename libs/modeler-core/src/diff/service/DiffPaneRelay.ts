import { LanguageQuery, Query } from "@miragon/bpmn-modeler-shared";
import { diffOriginSupports } from "@miragon/bpmn-modeler-types";

import { NotifierPort, SettingsPort } from "../../kernel/port/hostPorts";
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
 * A post to a pane that is hidden or gone is dropped with an info log line: the
 * pane asks again on its next resolve.
 */
export class DiffPaneRelay {
    private readonly sentTexts = new WeakMap<DiffPaneHandle, string>();
    // A resent file that does not import brings no ready, so such a pane must follow changes without one.
    private readonly resentPanes = new WeakSet<DiffPaneHandle>();

    constructor(
        private readonly notifier: NotifierPort,
        private readonly settings: SettingsPort,
        private readonly store: DiffPaneStore,
        private readonly fileQueryOf: FileQueryOf,
    ) {}

    /** Sends the pane its document's text as it is now; a failure is logged. */
    async sendFile(handle: DiffPaneHandle): Promise<void> {
        try {
            const text = handle.getText();
            this.sentTexts.set(handle, text);
            await handle.postMessage(this.fileQueryOf(handle, text));
        } catch (error) {
            this.notifier.logError(error as Error);
        }
    }

    /**
     * Marks the pane ready and sends it the locale; returns the panes once both
     * are ready. A pane that imported a text its document no longer holds is
     * sent its file again instead and stays not ready, so no diff marks the
     * wrong file.
     */
    async markReady(handle: DiffPaneHandle): Promise<ArmedDiff | undefined> {
        if (this.sentOutdatedFile(handle)) {
            this.resentPanes.add(handle);
            await this.sendFile(handle);
            return undefined;
        }
        this.resentPanes.delete(handle);
        handle.setReady();
        await this.sendLanguage(handle);

        return this.armedOf(handle);
    }

    /**
     * Sends the changed document at `uri` again to each pane that shows it and
     * is ready or was sent its file again, to import and compare anew.
     */
    async followFileChange(uri: string): Promise<void> {
        for (const handle of this.panesFollowingChangesOf(uri)) {
            await this.sendFile(handle);
        }
    }

    /** The pane's session with both of its panes, once both are attached and ready. */
    armedOf(handle: DiffPaneHandle): ArmedDiff | undefined {
        const session = this.store.sessionOf(handle);
        const panes = session?.armedPanes();
        return session && panes ? { session, ...panes } : undefined;
    }

    /** Whether the pane, in a diff that follows its files' changes, was sent a text its document no longer holds. */
    private sentOutdatedFile(handle: DiffPaneHandle): boolean {
        const sent = this.sentTexts.get(handle);
        const session = this.store.sessionOf(handle);
        return (
            sent !== undefined &&
            sent !== handle.getText() &&
            session !== undefined &&
            diffOriginSupports(session.origin, "followsFileChanges")
        );
    }

    /**
     * The panes showing `uri` that were sent a text its document no longer
     * holds and are ready or were sent their file again. A pane still on its
     * first import is sent its file again when it reports ready for an
     * outdated one.
     */
    private panesFollowingChangesOf(uri: string): DiffPaneHandle[] {
        return [...this.store.allSessions()]
            .flatMap((session) => session.attachedPanes())
            .filter(
                (handle) =>
                    handle.uri === uri &&
                    (handle.isReady() || this.resentPanes.has(handle)) &&
                    this.sentOutdatedFile(handle),
            );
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

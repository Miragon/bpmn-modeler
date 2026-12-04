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

/**
 * What every diff format does with its panes, whatever it compares: marks a
 * pane ready and tells the format once both are, relays a pane's message to
 * its partner, and keeps each pane's locale current.
 *
 * A post to a pane that is hidden or gone is dropped with an info log line: the
 * pane asks again on its next resolve.
 */
export class DiffPaneRelay {
    private readonly sentTexts = new WeakMap<DiffPaneHandle, string>();

    constructor(
        private readonly notifier: NotifierPort,
        private readonly settings: SettingsPort,
        private readonly store: DiffPaneStore,
    ) {}

    /** Marks the pane ready and sends it the locale; returns the panes once both are ready. */
    async markReady(handle: DiffPaneHandle): Promise<ArmedDiff | undefined> {
        handle.setReady();
        await this.sendLanguage(handle);

        return this.armedOf(handle);
    }

    /** The pane's session with both of its panes, once both are attached and ready. */
    armedOf(handle: DiffPaneHandle): ArmedDiff | undefined {
        const session = this.store.sessionOf(handle);
        const panes = session?.armedPanes();
        return session && panes ? { session, ...panes } : undefined;
    }

    /** Notes the text the pane was sent to import. */
    noteFileSent(handle: DiffPaneHandle, text: string): void {
        this.sentTexts.set(handle, text);
    }

    /**
     * Whether the pane, in a diff that follows its files' changes, was sent a
     * text its document no longer holds; diffing it would mark the wrong file.
     */
    sentOutdatedFile(handle: DiffPaneHandle): boolean {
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
     * The ready panes showing `uri` that were sent a text its document no
     * longer holds. A pane not ready yet is sent its file again when it
     * reports ready for an outdated one.
     */
    panesFollowingChangesOf(uri: string): DiffPaneHandle[] {
        return [...this.store.allSessions()]
            .flatMap((session) => session.attachedPanes())
            .filter(
                (handle) => handle.uri === uri && handle.isReady() && this.sentOutdatedFile(handle),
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

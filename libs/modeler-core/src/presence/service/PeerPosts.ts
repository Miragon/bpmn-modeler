import { PeerPresenceQuery } from "@miragon/bpmn-modeler-shared";
import type { Peer } from "@miragon/bpmn-modeler-types/domain";

import { EditorSessionStore } from "../../editorSession/service/EditorSessionStore";
import { LoggerPort } from "../../kernel/port/hostPorts";
import { PeerDelivery } from "../domain/peerDelivery";
import { hasPointerAudience } from "../domain/pointerAudience";

interface Page {
    readonly delivery: PeerDelivery;
    /** The last post failed, and the log says so. */
    failing: boolean;
}

/** Sends each page who else works on its document: once it asked for the document, then on each change. */
export class PeerPosts {
    /** By editor session: a page can ask before its session reaches a participant. */
    private readonly pages = new WeakMap<object, Page>();

    constructor(
        private readonly store: EditorSessionStore,
        private readonly logger: LoggerPort,
    ) {}

    /** The page booted and got its document. */
    pageAsked(editorId: string): void {
        this.pageOf(editorId)?.delivery.pageAsked();
    }

    announce(editorId: string, peers: readonly Peer[]): void {
        const page = this.pageOf(editorId);
        if (!page?.delivery.isDue(peers)) return;
        page.delivery.sent(peers);
        void this.post(editorId, page, peers);
    }

    private pageOf(editorId: string): Page | undefined {
        const session = this.store.captureEditorSession(editorId);
        if (!session) return undefined;
        const known = this.pages.get(session);
        if (known) return known;
        const page: Page = { delivery: new PeerDelivery(), failing: false };
        this.pages.set(session, page);
        return page;
    }

    private async post(editorId: string, page: Page, peers: readonly Peer[]): Promise<void> {
        try {
            const outcome = await this.store.postUnlessUnloaded(
                editorId,
                new PeerPresenceQuery(peers, hasPointerAudience(peers)),
            );
            if (outcome !== "sent") page.delivery.missed(peers);
            page.failing = false;
        } catch (error) {
            page.delivery.missed(peers);
            if (!page.failing) this.logger.logError(error as Error);
            page.failing = true;
        }
    }
}

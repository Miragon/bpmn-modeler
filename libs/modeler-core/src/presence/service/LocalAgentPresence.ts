import { PeerPresenceQuery } from "@miragon/bpmn-modeler-shared";

import {
    EditorSessionContext,
    EditorSessionParticipant,
} from "../../editorSession/domain/EditorSessionParticipant";
import { EditorSessionStore } from "../../editorSession/service/EditorSessionStore";
import { LoggerPort } from "../../kernel/port/hostPorts";
import {
    AgentDocument,
    agentDocument,
    AgentRecords,
    agentsOn,
    NO_AGENT_RECORDS,
} from "../domain/agentRecords";
import { PeerDelivery } from "../domain/peerDelivery";
import { AgentRecordSource } from "../port/AgentRecordSource";
import { AgentRecordReader } from "./AgentRecordReader";

const PAUSE_BETWEEN_READS_MS = 500;
const EXPIRY_TICK_MS = 500;

interface WatchedEditor {
    readonly session: EditorSessionContext;
    readonly document: AgentDocument;
    readonly delivery: PeerDelivery;
    /** The last post failed, and the log says so. */
    failing: boolean;
}

/**
 * Tells each open editor which local agents work on its file. One loop reads
 * the records for every editor of the host process, and only while one is
 * shown. Expiry has a tick of its own, so a disk that hangs keeps no agent.
 */
export class LocalAgentPresence implements EditorSessionParticipant {
    private readonly reader: AgentRecordReader;
    private readonly watched = new Set<WatchedEditor>();
    /** By editor session: a page can ask before its session reaches {@link onResolve}. */
    private readonly deliveries = new WeakMap<object, PeerDelivery>();
    private records: AgentRecords = NO_AGENT_RECORDS;
    private reading = false;
    private nextRead: ReturnType<typeof setTimeout> | undefined;
    private expiryTick: ReturnType<typeof setInterval> | undefined;

    constructor(
        private readonly store: EditorSessionStore,
        source: AgentRecordSource,
        private readonly logger: LoggerPort,
    ) {
        this.reader = new AgentRecordReader(source, logger);
    }

    onResolve(session: EditorSessionContext): void {
        const handle = this.store.requireHandle(session.editorId);
        const document = agentDocument(handle.documentUriString(), handle.documentFsPath());
        if (!document) return;
        const delivery = this.deliveryOf(handle);
        const editor: WatchedEditor = { session, document, delivery, failing: false };
        this.watched.add(editor);
        session.onDispose(() => {
            this.watched.delete(editor);
            this.followShownEditors();
        });
        session.onShownChange(() => this.followShownEditors());
        this.followShownEditors();
    }

    /** The page booted and got its document: it is owed the agents of this moment. */
    pageAsked(editorId: string): void {
        const handle = this.store.captureEditorSession(editorId);
        if (!handle) return;
        this.deliveryOf(handle).pageAsked();
        this.watched.forEach((editor) => this.announce(editor));
    }

    dispose(): void {
        this.watched.clear();
        this.followShownEditors();
    }

    private deliveryOf(handle: object): PeerDelivery {
        const known = this.deliveries.get(handle);
        if (known) return known;
        const delivery = new PeerDelivery();
        this.deliveries.set(handle, delivery);
        return delivery;
    }

    private shownEditors(): WatchedEditor[] {
        return [...this.watched].filter(({ session }) => session.isShown());
    }

    private followShownEditors(): void {
        if (this.shownEditors().length === 0) {
            clearTimeout(this.nextRead);
            clearInterval(this.expiryTick);
            this.nextRead = undefined;
            this.expiryTick = undefined;
            return;
        }
        this.announceShown();
        this.expiryTick ??= setInterval(() => this.announceShown(), EXPIRY_TICK_MS);
        if (!this.reading && this.nextRead === undefined) void this.read();
    }

    private async read(): Promise<void> {
        this.reading = true;
        try {
            const documents = [...this.watched].map(({ document }) => document);
            this.records = await this.reader.read(documents, this.records);
        } finally {
            this.reading = false;
        }
        this.announceShown();
        this.nextRead = setTimeout(() => {
            this.nextRead = undefined;
            this.followShownEditors();
        }, PAUSE_BETWEEN_READS_MS);
    }

    private announceShown(): void {
        this.shownEditors().forEach((editor) => this.announce(editor));
    }

    private announce(editor: WatchedEditor): void {
        const peers = agentsOn(editor.document, this.records, Date.now());
        if (!editor.delivery.isDue(peers)) return;
        editor.delivery.sent(peers);
        void this.post(editor, new PeerPresenceQuery(peers));
    }

    private async post(editor: WatchedEditor, snapshot: PeerPresenceQuery): Promise<void> {
        const { delivery, session } = editor;
        try {
            const outcome = await this.store.postUnlessUnloaded(session.editorId, snapshot);
            if (outcome !== "sent") delivery.missed(snapshot.peers);
            editor.failing = false;
        } catch (error) {
            delivery.missed(snapshot.peers);
            if (!editor.failing) this.logger.logError(error as Error);
            editor.failing = true;
        }
    }
}

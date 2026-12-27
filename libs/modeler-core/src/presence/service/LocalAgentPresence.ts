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
import { AgentRecordSource } from "../port/AgentRecordSource";
import { AgentRecordReader } from "./AgentRecordReader";
import { PeerPosts } from "./PeerPosts";

const PAUSE_BETWEEN_READS_MS = 500;
const EXPIRY_TICK_MS = 500;

interface WatchedEditor {
    readonly session: EditorSessionContext;
    readonly document: AgentDocument;
}

/**
 * Tells each open editor which local agents work on its file. One loop reads
 * the records for every editor of the host process, and only while one is
 * shown. Expiry has a tick of its own, so a disk that hangs keeps no agent.
 */
export class LocalAgentPresence implements EditorSessionParticipant {
    private readonly reader: AgentRecordReader;
    private readonly watched = new Set<WatchedEditor>();
    private readonly posts: PeerPosts;
    private records: AgentRecords = NO_AGENT_RECORDS;
    private reading = false;
    private nextRead: ReturnType<typeof setTimeout> | undefined;
    private expiryTick: ReturnType<typeof setInterval> | undefined;

    constructor(
        private readonly store: EditorSessionStore,
        source: AgentRecordSource,
        logger: LoggerPort,
    ) {
        this.reader = new AgentRecordReader(source, logger);
        this.posts = new PeerPosts(store, logger);
    }

    onResolve(session: EditorSessionContext): void {
        const handle = this.store.requireHandle(session.editorId);
        const document = agentDocument(handle.documentUriString(), handle.documentFsPath());
        if (!document) return;
        const editor: WatchedEditor = { session, document };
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
        this.posts.pageAsked(editorId);
        this.watched.forEach((editor) => this.announce(editor));
    }

    dispose(): void {
        this.watched.clear();
        this.followShownEditors();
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

    private announce({ session, document }: WatchedEditor): void {
        this.posts.announce(session.editorId, agentsOn(document, this.records, Date.now()));
    }
}

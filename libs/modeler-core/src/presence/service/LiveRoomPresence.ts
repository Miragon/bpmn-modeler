import type { Peer } from "@miragon/bpmn-modeler-types/domain";

import {
    EditorSessionContext,
    EditorSessionParticipant,
} from "../../editorSession/domain/EditorSessionParticipant";
import { EditorSessionStore } from "../../editorSession/service/EditorSessionStore";
import { LoggerPort } from "../../kernel/port/hostPorts";
import { isRoomDocument } from "../domain/roomDocument";
import { RoomPresence, RoomPresenceSource } from "../port/RoomPresenceSource";
import { PeerPosts } from "./PeerPosts";

interface RoomEditor {
    readonly session: EditorSessionContext;
    readonly documentUri: string;
    room?: RoomPresence;
    opening: boolean;
    peers: readonly Peer[];
}

/**
 * Lets an editor take part in the live room of its document: its page shows the
 * others, and the others see what its user selects for as long as the diagram
 * is in view, with or without focus.
 */
export class LiveRoomPresence implements EditorSessionParticipant {
    private readonly editors = new Set<RoomEditor>();
    /** By editor session: a page can select before its session reaches {@link onResolve}. */
    private readonly selections = new WeakMap<object, readonly string[]>();
    private readonly posts: PeerPosts;

    constructor(
        private readonly store: EditorSessionStore,
        private readonly source: RoomPresenceSource,
        logger: LoggerPort,
    ) {
        this.posts = new PeerPosts(store, logger);
    }

    onResolve(session: EditorSessionContext): void {
        const documentUri = this.store.requireHandle(session.editorId).documentUriString();
        if (!isRoomDocument(documentUri)) return;
        const editor: RoomEditor = { session, documentUri, opening: false, peers: [] };
        this.editors.add(editor);
        session.onDispose(() => this.leave(editor));
        session.onShownChange(() => this.follow(editor));
        this.follow(editor);
    }

    /** The page booted and got its document: it selects nothing yet and knows no peers. */
    pageAsked(editorId: string): void {
        this.posts.pageAsked(editorId);
        this.selectionChanged(editorId, []);
        this.editors.forEach((editor) => this.announce(editor));
    }

    selectionChanged(editorId: string, selection: readonly string[]): void {
        const session = this.store.captureEditorSession(editorId);
        if (!session) return;
        this.selections.set(session, selection);
        this.editors.forEach((editor) => {
            if (editor.session.editorId === editorId) this.publish(editor);
        });
    }

    dispose(): void {
        this.editors.forEach((editor) => this.leave(editor));
    }

    private follow(editor: RoomEditor): void {
        this.publish(editor);
        this.announce(editor);
        if (editor.session.isShown() && !editor.room && !editor.opening) void this.enter(editor);
    }

    private async enter(editor: RoomEditor): Promise<void> {
        editor.opening = true;
        const room = await this.source.open(editor.documentUri);
        editor.opening = false;
        if (!room) return;
        if (!this.editors.has(editor)) {
            room.dispose();
            return;
        }
        editor.room = room;
        this.publish(editor);
        room.onPeers((peers) => {
            editor.peers = peers;
            this.announce(editor);
        });
    }

    private leave(editor: RoomEditor): void {
        this.editors.delete(editor);
        editor.room?.dispose();
    }

    private publish({ session, room }: RoomEditor): void {
        room?.publish(session.isShown() ? this.selectionOf(session.editorId) : null);
    }

    private announce({ session, peers }: RoomEditor): void {
        if (session.isShown()) this.posts.announce(session.editorId, peers);
    }

    private selectionOf(editorId: string): readonly string[] {
        const session = this.store.captureEditorSession(editorId);
        return (session && this.selections.get(session)) ?? [];
    }
}

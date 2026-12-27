import type { Peer } from "@miragon/bpmn-modeler-types/domain";

import {
    EditorSessionContext,
    EditorSessionParticipant,
} from "../../editorSession/domain/EditorSessionParticipant";
import { EditorSessionStore } from "../../editorSession/service/EditorSessionStore";
import { LoggerPort } from "../../kernel/port/hostPorts";
import { isRoomDocument } from "../domain/roomDocument";
import { RoomCanvas, RoomPresence, RoomPresenceSource } from "../port/RoomPresenceSource";
import { PeerPosts } from "./PeerPosts";

const NOTHING: RoomCanvas = { selection: [], cursor: null };

interface RoomEditor {
    readonly session: EditorSessionContext;
    readonly documentUri: string;
    room?: RoomPresence;
    opening: boolean;
    peers: readonly Peer[];
}

/**
 * Lets an editor take part in the live room of its document: its page shows the
 * others, and the others see what its user selects and points at for as long as
 * the diagram is in view, with or without focus.
 */
export class LiveRoomPresence implements EditorSessionParticipant {
    private readonly editors = new Set<RoomEditor>();
    /** By editor session: a page can select before its session reaches {@link onResolve}. */
    private readonly canvases = new WeakMap<object, RoomCanvas>();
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
        session.onShownChange((isShown) => {
            // When a hidden page hears that the pointer left it is up to the browser.
            if (!isShown) this.pointerMoved(session.editorId, null);
            this.follow(editor);
        });
        this.follow(editor);
    }

    /** The page booted and got its document: it selects nothing yet, has no pointer and knows no peers. */
    pageAsked(editorId: string): void {
        this.posts.pageAsked(editorId);
        this.change(editorId, NOTHING);
        this.editors.forEach((editor) => this.announce(editor));
    }

    selectionChanged(editorId: string, selection: readonly string[]): void {
        this.change(editorId, { selection });
    }

    pointerMoved(editorId: string, cursor: RoomCanvas["cursor"]): void {
        this.change(editorId, { cursor });
    }

    dispose(): void {
        this.editors.forEach((editor) => this.leave(editor));
    }

    private change(editorId: string, change: Partial<RoomCanvas>): void {
        const session = this.store.captureEditorSession(editorId);
        if (!session) return;
        this.canvases.set(session, { ...this.canvasOf(editorId), ...change });
        this.editors.forEach((editor) => {
            if (editor.session.editorId === editorId) this.publish(editor);
        });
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
        room?.publish(session.isShown() ? this.canvasOf(session.editorId) : null);
    }

    private announce({ session, peers }: RoomEditor): void {
        if (session.isShown()) this.posts.announce(session.editorId, peers);
    }

    private canvasOf(editorId: string): RoomCanvas {
        const session = this.store.captureEditorSession(editorId);
        return (session && this.canvases.get(session)) ?? NOTHING;
    }
}

import type { CanvasPresence, Peer } from "@miragon/bpmn-modeler-types/domain";

/** What the others in a room see of an editor. */
export interface RoomCanvas {
    /** An empty list for nothing selected. */
    readonly selection: readonly string[];
    readonly cursor: CanvasPresence["cursor"];
}

/** One editor's part in the live room of its document. No method throws. */
export interface RoomPresence {
    /**
     * Shows the others in the room what the editor's user selects and points at; `null` withdraws
     * the editor from the room until the next call.
     */
    publish(canvas: RoomCanvas | null): void;

    /**
     * Calls the listener with everyone else in the room: at once, then on every change, a moved
     * pointer included, until {@link dispose}.
     */
    onPeers(listener: (peers: readonly Peer[]) => void): void;

    /** Withdraws the editor and ends the calls. */
    dispose(): void;
}

/** What gives access to the live rooms: designIQ, where the host has it. */
export interface RoomPresenceSource {
    /**
     * The room of the document. `undefined`, never a rejection, when there is none to be had now;
     * a later call may find one.
     */
    open(documentUri: string): Promise<RoomPresence | undefined>;
}

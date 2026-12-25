/**
 * Who else works on a document, in the shape designIQ's `design-iq-api.d.ts` (v1) gives it.
 * designIQ may add fields to `Peer` and `CanvasPresence`; a reader ignores what it does not know.
 */

/** @experimental Closed: v1 adds no field here. */
export interface PeerUser {
    /** Shown as delivered. */
    name: string;
    /** A hex colour, tuned for a light canvas. */
    color: string;
    /** The colour's slot (0 to 6) in designIQ's identity palette, `null` for a colour outside it. */
    colorSlot: number | null;
    kind: "human" | "agent";
}

/** @experimental Where a peer works on the canvas. */
export interface CanvasPresence {
    cursor: { x: number; y: number } | null;
    /** The model's own element ids, never a label's, a DI's or a plane's. */
    selection: string[];
}

/** @experimental One person or agent who has the document open. */
export interface Peer {
    /** A key within one snapshot, nothing more. */
    clientId: number;
    user: PeerUser;
    /** Absent while the peer has published no canvas. */
    canvas?: CanvasPresence;
}

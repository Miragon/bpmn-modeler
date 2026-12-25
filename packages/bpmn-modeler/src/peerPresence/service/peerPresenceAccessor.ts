import type { Peer } from "@miragon/bpmn-modeler-types";

import { PEER_PRESENCE } from "../domain/peerPresenceName";

export type { CanvasPresence, Peer, PeerUser } from "@miragon/bpmn-modeler-types";

/** @experimental What a host calls on a surface's peer presence feature. */
export interface PeerPresenceAccessor {
    /**
     * Shows who else works on the document, in place of the snapshot before. The surface keeps it
     * and draws it again after every import; ids the view does not know are not drawn.
     */
    show(peers: readonly Peer[]): void;
}

interface PresenceInjector {
    get<T>(name: string, strict: false): T | null;
}

/** @experimental `undefined` on a surface built without the peer presence feature. */
export function peerPresenceOf(surface: {
    getService<T>(name: string): T;
}): PeerPresenceAccessor | undefined {
    const presence = surface
        .getService<PresenceInjector>("injector")
        .get<PeerPresenceAccessor>(PEER_PRESENCE, false);
    return presence ? { show: (peers) => presence.show(peers) } : undefined;
}

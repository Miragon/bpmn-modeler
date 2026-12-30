import type { CanvasPresence, Peer } from "@miragon/bpmn-modeler-types";

import { OWN_POINTER, OWN_SELECTION, PEER_PRESENCE } from "../domain/peerPresenceName";
import type { OwnPointer } from "./OwnPointer";
import type { OwnSelection } from "./OwnSelection";
import type { PeerPresence } from "./PeerPresence";

export type { CanvasPresence, Peer, PeerUser } from "@miragon/bpmn-modeler-types";

/** @experimental What a host calls on a surface's peer presence feature. */
export interface PeerPresenceAccessor {
    /**
     * Shows who else works on the document, in place of the snapshot before. The surface keeps it
     * and draws it again after every import; ids the view does not know are not drawn.
     */
    show(peers: readonly Peer[]): void;

    /**
     * Calls the listener with what this surface's user selects, for a host to share: once the first
     * diagram is imported, then on every change that settles. The ids are the model's own, at most
     * 50, a label as its element. A re-import that keeps the selection is no change. Add the
     * listener before the first `loadDiagram`: one added later is called with the next change only.
     *
     * @returns a disposer that ends the calls.
     */
    onSelection(listener: (elementIds: string[]) => void): () => void;

    /**
     * Calls the listener with where this surface's user points, for a host to share: in the
     * coordinates of the diagram's root view, unchanged by zoom and scroll, at most every 33 ms.
     * `null` once the pointer leaves the canvas or a sub-process is open, whose plane has
     * coordinates of its own. Nothing is called before the pointer first moves over the diagram.
     *
     * @returns a disposer that ends the calls. The surface follows the pointer only until then.
     */
    onPointer(listener: (pointer: CanvasPresence["cursor"]) => void): () => void;
}

interface PresenceInjector {
    get<T>(name: string, strict: false): T | null;
}

/** @experimental `undefined` on a surface built without the peer presence feature. */
export function peerPresenceOf(surface: {
    getService<T>(name: string): T;
}): PeerPresenceAccessor | undefined {
    const injector = surface.getService<PresenceInjector>("injector");
    const presence = injector.get<PeerPresence>(PEER_PRESENCE, false);
    const ownSelection = injector.get<OwnSelection>(OWN_SELECTION, false);
    const ownPointer = injector.get<OwnPointer>(OWN_POINTER, false);
    if (!presence || !ownSelection || !ownPointer) return undefined;
    return {
        show: (peers) => presence.show(peers),
        onSelection: (listener) => ownSelection.onChange(listener),
        onPointer: (listener) => ownPointer.onMove(listener),
    };
}

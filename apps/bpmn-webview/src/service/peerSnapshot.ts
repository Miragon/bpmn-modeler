import type { PeerPresenceQuery } from "@miragon/bpmn-modeler-shared";
import type { Peer } from "@miragon/bpmn-modeler-types";

interface PeerView {
    show(peers: readonly Peer[]): void;
}

/** Keeps the newest snapshot of who else works on the document, for the surface a mode switch builds next. */
export class PeerSnapshot {
    private peers: readonly Peer[] = [];

    private view: PeerView | undefined;

    readonly handlers = {
        PeerPresenceQuery: ({ peers }: PeerPresenceQuery): void => {
            this.peers = peers;
            this.view?.show(peers);
        },
    };

    showOn(view: PeerView | undefined): void {
        this.view = view;
        view?.show(this.peers);
    }
}

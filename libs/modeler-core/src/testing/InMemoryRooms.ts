import type { Peer } from "@miragon/bpmn-modeler-types";

import { RoomCanvas, RoomPresence, RoomPresenceSource } from "../presence/port/RoomPresenceSource";

interface Seat {
    readonly uri: string;
    published: RoomCanvas | null;
    listener?: (peers: readonly Peer[]) => void;
}

/** A {@link RoomPresenceSource} whose rooms hold the peers a spec puts there. */
export class InMemoryRooms implements RoomPresenceSource {
    /** The documents whose room was asked for, in order. */
    readonly asked: string[] = [];
    /** `false`: designIQ is not there. */
    available = true;
    /** While set, opening a room waits for it, as while designIQ starts. */
    starting: Promise<void> | undefined;

    private readonly peers = new Map<string, readonly Peer[]>();
    private readonly seats = new Set<Seat>();

    async open(documentUri: string): Promise<RoomPresence | undefined> {
        this.asked.push(documentUri);
        await this.starting;
        if (!this.available) return undefined;
        const seat: Seat = { uri: documentUri, published: null };
        this.seats.add(seat);
        return {
            publish: (canvas) => {
                seat.published = canvas;
            },
            onPeers: (listener) => {
                if (!this.seats.has(seat)) return;
                seat.listener = listener;
                listener(this.peers.get(documentUri) ?? []);
            },
            dispose: () => {
                this.seats.delete(seat);
            },
        };
    }

    setPeers(uri: string, peers: readonly Peer[]): void {
        this.peers.set(uri, peers);
        this.seatsAt(uri).forEach(({ listener }) => listener?.(peers));
    }

    /** What the others in the room see of our editors; one entry per editor that is there. */
    canvasesIn(uri: string): RoomCanvas[] {
        return this.seatsAt(uri).flatMap(({ published }) => (published ? [published] : []));
    }

    selectionsIn(uri: string): (readonly string[])[] {
        return this.canvasesIn(uri).map(({ selection }) => selection);
    }

    get openSeats(): number {
        return this.seats.size;
    }

    private seatsAt(uri: string): Seat[] {
        return [...this.seats].filter((seat) => seat.uri === uri);
    }
}

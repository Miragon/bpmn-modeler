import type {
    DesignIqExports,
    DocumentPresence,
    Peer,
    PublishedCanvas,
} from "../modeler/bpmn/adapter/out/design-iq-api";

const withoutCursors = (peers: Peer[]): Peer[] =>
    peers.map(({ canvas, ...peer }) => ({
        ...structuredClone(peer),
        ...(canvas && { canvas: { selection: [...canvas.selection], cursor: null } }),
    }));

/** One room of designIQ, as the extension's `v1` gives access to it. */
class FakeRoom {
    private peers: Peer[] = [];
    private readonly handles = new Map<object, PublishedCanvas | null>();
    private readonly listeners = new Map<object, (peers: Peer[]) => void>();

    handle(): DocumentPresence {
        const key = {};
        this.handles.set(key, null);
        return {
            publish: (canvas) => {
                if (this.handles.has(key)) this.handles.set(key, canvas);
            },
            onPeers: (listener, options) => {
                if (!this.handles.has(key)) return { dispose: () => undefined };
                const deliver = (peers: Peer[]) =>
                    listener(options?.cursors ? structuredClone(peers) : withoutCursors(peers));
                this.listeners.set(key, deliver);
                deliver(this.peers);
                return { dispose: () => this.listeners.delete(key) };
            },
            dispose: () => {
                this.handles.delete(key);
                this.listeners.delete(key);
            },
        };
    }

    setPeers(peers: Peer[]): void {
        this.peers = peers;
        this.listeners.forEach((deliver) => deliver(peers));
    }

    /** What the room sees, one entry per handle that is there. */
    canvases(): PublishedCanvas[] {
        return [...this.handles.values()].filter((canvas) => canvas !== null);
    }
}

/** The designIQ extension as `extensions.getExtension` answers it, over one empty room. */
export class FakeDesignIq {
    readonly room = new FakeRoom();
    /** What `v1.presence` was asked for. */
    readonly asked: string[] = [];
    activations = 0;
    isActive = false;

    private readonly running: DesignIqExports = {
        v1: {
            presence: (uri) => {
                this.asked.push(String(uri));
                return this.room.handle();
            },
        },
    };

    get exports(): DesignIqExports {
        if (!this.isActive) throw new Error("the extension is not active");
        return this.running;
    }

    async activate(): Promise<DesignIqExports> {
        this.activations++;
        this.isActive = true;
        return this.running;
    }
}

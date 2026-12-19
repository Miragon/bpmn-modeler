import type { ChainPeer } from "../../port/ChainPeer";

interface BundledPeer extends ChainPeer {
    destroy(): void;
}

/** The peer bundled from the designIQ state under test (`peer/peer.mjs`). */
export class LiveClientPeer implements ChainPeer {
    private constructor(private readonly bundled: BundledPeer) {}

    /** Resolves once the room synced: through the relay, which proves the whole path to the Live Host. */
    static async open(
        bundlePath: string,
        url: string,
        room: string,
        importModule: (path: string) => Promise<unknown>,
    ): Promise<LiveClientPeer> {
        const { openPeer } = (await importModule(bundlePath)) as {
            openPeer(url: string, room: string, token: string): Promise<BundledPeer>;
        };
        return new LiveClientPeer(await openPeer(url, room, "real-chain-soak-peer"));
    }

    text(): string {
        return this.bundled.text();
    }

    write(text: string): number {
        return this.bundled.write(text);
    }

    lastChangeAt(): number {
        return this.bundled.lastChangeAt();
    }

    connectionLosses(): number {
        return this.bundled.connectionLosses();
    }

    destroy(): void {
        this.bundled.destroy();
    }
}

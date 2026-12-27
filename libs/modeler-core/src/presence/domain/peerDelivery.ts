import type { Peer } from "@miragon/bpmn-modeler-types/domain";

/** Which snapshot of the peers one page was sent, and whether it is owed another. */
export class PeerDelivery {
    private asked = false;
    private latest: string | undefined;

    /** The page booted and asked for its document: it knows no peers. */
    pageAsked(): void {
        this.asked = true;
        this.latest = undefined;
    }

    /** An empty snapshot is owed too: it tells the page that nobody is there. */
    isDue(peers: readonly Peer[]): boolean {
        return this.asked && this.latest !== JSON.stringify(peers);
    }

    sent(peers: readonly Peer[]): void {
        this.latest = JSON.stringify(peers);
    }

    /** `peers` did not reach the page. */
    missed(peers: readonly Peer[]): void {
        if (this.latest === JSON.stringify(peers)) this.latest = undefined;
    }
}

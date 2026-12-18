import { connect, createServer, type Server, type Socket } from "node:net";
import type { AddressInfo } from "node:net";

import type { PeerLink } from "../../port/PeerLink";

/**
 * localhost:<port> in the container to the Live Host on the machine that runs
 * the container. Clients address the host as localhost, which its
 * LIVE_AUTH=none host check and designIQ's plain-http handling want. A hold
 * buffers both directions of every connection, as a client with latency.
 */
export class LiveHostRelay implements PeerLink {
    private held = false;
    private readonly flushes = new Set<() => void>();
    private server: Server | undefined;

    /** `listenPort` 0 picks a free port; read it from `port`. */
    static start(
        upstreamPort: number,
        hostName: string,
        listenPort = upstreamPort,
    ): Promise<LiveHostRelay> {
        const relay = new LiveHostRelay();
        const server = createServer((client) => {
            const upstream = connect({ host: hostName, port: upstreamPort });
            client.setNoDelay(true);
            upstream.setNoDelay(true);
            const flushes = [relay.forward(client, upstream), relay.forward(upstream, client)];
            const close = () => {
                for (const flush of flushes) relay.flushes.delete(flush);
                client.destroy();
                upstream.destroy();
            };
            client.on("error", close);
            upstream.on("error", close);
            client.on("close", close);
            upstream.on("close", close);
        });
        relay.server = server;
        return new Promise((done, fail) => {
            server.once("error", fail);
            server.listen(listenPort, "127.0.0.1", () => done(relay));
        });
    }

    get port(): number {
        return (this.server?.address() as AddressInfo).port;
    }

    hold(): void {
        this.held = true;
    }

    resume(): void {
        this.held = false;
        for (const flush of this.flushes) flush();
    }

    close(): Promise<void> {
        return new Promise((done) => (this.server ? this.server.close(() => done()) : done()));
    }

    private forward(from: Socket, to: Socket): () => void {
        const queued: Buffer[] = [];
        const flush = () => {
            for (const chunk of queued.splice(0)) to.write(chunk);
        };
        from.on("data", (chunk: Buffer) => {
            if (this.held) queued.push(chunk);
            else to.write(chunk);
        });
        from.on("end", () => {
            flush();
            to.end();
        });
        this.flushes.add(flush);
        return flush;
    }
}

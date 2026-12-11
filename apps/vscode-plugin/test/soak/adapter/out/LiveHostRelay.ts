import { connect, createServer, type Server } from "node:net";

/**
 * localhost:<port> in the container to the Live Host on the machine that runs
 * the container. Clients address the host as localhost, which its
 * LIVE_AUTH=none host check and designIQ's plain-http handling want.
 */
export class LiveHostRelay {
    private constructor(private readonly server: Server) {}

    static start(port: number, hostName: string): Promise<LiveHostRelay> {
        const server = createServer((client) => {
            const upstream = connect({ host: hostName, port });
            client.setNoDelay(true);
            upstream.setNoDelay(true);
            client.pipe(upstream);
            upstream.pipe(client);
            const close = () => {
                client.destroy();
                upstream.destroy();
            };
            client.on("error", close);
            upstream.on("error", close);
        });
        return new Promise((done, fail) => {
            server.once("error", fail);
            server.listen(port, "127.0.0.1", () => done(new LiveHostRelay(server)));
        });
    }

    close(): Promise<void> {
        return new Promise((done) => this.server.close(() => done()));
    }
}

import { connect, createServer, type Server, type Socket } from "node:net";
import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it } from "vitest";

import { LiveHostRelay } from "./LiveHostRelay";

const delay = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

interface End {
    readonly received: () => string;
    readonly send: (text: string) => void;
}

function endOf(socket: Socket): End {
    let text = "";
    socket.on("data", (chunk: Buffer) => (text += chunk.toString("utf8")));
    return { received: () => text, send: (chunk) => socket.write(chunk) };
}

// The upstream does not echo, so each direction of the hold is seen on its own.
describe("LiveHostRelay", () => {
    let upstreamServer: Server | undefined;
    let relay: LiveHostRelay | undefined;
    let client: Socket | undefined;

    afterEach(async () => {
        client?.destroy();
        await relay?.close();
        await new Promise<void>((done) =>
            upstreamServer ? upstreamServer.close(() => done()) : done(),
        );
    });

    async function connected(): Promise<{ client: End; upstream: End }> {
        let accepted: (socket: Socket) => void = () => undefined;
        const upstreamSocket = new Promise<Socket>((done) => (accepted = done));
        upstreamServer = createServer((socket) => accepted(socket));
        await new Promise<void>((done) => upstreamServer?.listen(0, "127.0.0.1", () => done()));
        const upstreamPort = (upstreamServer.address() as AddressInfo).port;
        relay = await LiveHostRelay.start(upstreamPort, "127.0.0.1", 0);
        const socket = connect({ host: "127.0.0.1", port: relay.port });
        client = socket;
        await new Promise<void>((done) => socket.once("connect", () => done()));
        return { client: endOf(socket), upstream: endOf(await upstreamSocket) };
    }

    it("relays both ways while not held", async () => {
        const ends = await connected();
        ends.client.send("a");
        ends.upstream.send("x");
        await delay(50);
        expect([ends.upstream.received(), ends.client.received()]).toEqual(["a", "x"]);
    });

    it.each([
        ["the client sends", "client", "upstream"],
        ["the upstream sends", "upstream", "client"],
    ] as const)(
        "holds what %s until it resumes, then delivers it in order",
        async (_name, from, to) => {
            const ends = await connected();
            relay?.hold();
            ends[from].send("a");
            ends[from].send("b");
            await delay(50);
            expect(ends[to].received()).toBe("");
            relay?.resume();
            await delay(50);
            expect(ends[to].received()).toBe("ab");
        },
    );
});

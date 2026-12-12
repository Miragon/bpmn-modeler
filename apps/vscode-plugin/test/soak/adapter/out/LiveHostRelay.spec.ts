import { connect, createServer, type Server, type Socket } from "node:net";
import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it } from "vitest";

import { LiveHostRelay } from "./LiveHostRelay";

const delay = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

describe("LiveHostRelay", () => {
    let echo: Server | undefined;
    let relay: LiveHostRelay | undefined;
    let client: Socket | undefined;

    afterEach(async () => {
        client?.destroy();
        await relay?.close();
        await new Promise<void>((done) => (echo ? echo.close(() => done()) : done()));
    });

    async function connected(): Promise<{ received: () => string; send: (text: string) => void }> {
        echo = createServer((socket) => socket.pipe(socket));
        await new Promise<void>((done) => echo?.listen(0, "127.0.0.1", () => done()));
        const upstreamPort = (echo.address() as AddressInfo).port;
        relay = await LiveHostRelay.start(upstreamPort, "127.0.0.1", 0);
        const socket = connect({ host: "127.0.0.1", port: relay.port });
        client = socket;
        await new Promise<void>((done) => socket.once("connect", () => done()));
        let text = "";
        socket.on("data", (chunk: Buffer) => (text += chunk.toString("utf8")));
        return { received: () => text, send: (chunk) => socket.write(chunk) };
    }

    it("relays both ways while not held", async () => {
        const { received, send } = await connected();
        send("a");
        await delay(50);
        expect(received()).toBe("a");
    });

    it("holds what is sent until it resumes, then delivers it in order", async () => {
        const { received, send } = await connected();
        relay?.hold();
        send("a");
        send("b");
        await delay(50);
        expect(received()).toBe("");
        relay?.resume();
        await delay(50);
        expect(received()).toBe("ab");
    });
});

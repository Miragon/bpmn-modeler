import { readFile } from "node:fs/promises";
import { join } from "node:path";

/** The file a companion extension writes into its folder once it listens. */
export const ENDPOINT_FILE = "endpoint.json";
const RETRY_INTERVAL_MS = 100;
const delay = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

interface Endpoint {
    port: number;
    token: string;
}

/** A call the extension ran, or one that never reached it and can be sent again. */
type Attempt = { reached: true; result: unknown } | { reached: false; reason: unknown };

function isConnectionRefused(error: unknown): boolean {
    const cause = (error as { cause?: { code?: string; errors?: { code?: string }[] } }).cause;
    return (
        cause?.code === "ECONNREFUSED" ||
        (cause?.errors ?? []).some(({ code }) => code === "ECONNREFUSED")
    );
}

/**
 * Calls a companion extension that serves POST `{ operation, payload }` on
 * 127.0.0.1 behind the bearer token of its endpoint file.
 */
export class LoopbackClient {
    constructor(
        readonly extensionPath: string,
        private readonly timeoutMs: number,
        /** Names the extension in errors, such as "the smoke driver". */
        private readonly name: string,
    ) {}

    /** Waits for the window's extension host, also after a reload, which starts a new one on a new port. */
    async call(operation: string, payload?: unknown): Promise<unknown> {
        const deadline = Date.now() + this.timeoutMs;
        let lastReason: unknown = new Error("no attempt was made");
        while (Date.now() < deadline) {
            const attempt = await this.send(operation, payload, deadline);
            if (attempt.reached) return attempt.result;
            lastReason = attempt.reason;
            await delay(RETRY_INTERVAL_MS);
        }
        throw new Error(
            `${this.name} was not reachable within ${this.timeoutMs} ms: ${String(lastReason)}`,
        );
    }

    /** Throws once the extension has the call: sending it again could run it twice. */
    private async send(operation: string, payload: unknown, deadline: number): Promise<Attempt> {
        const endpoint = await readFile(join(this.extensionPath, ENDPOINT_FILE), "utf8")
            .then((text) => JSON.parse(text) as Endpoint)
            .catch((reason: unknown) => ({ reason }));
        // Not written yet, or the window is halfway through writing it.
        if ("reason" in endpoint) return { reached: false, reason: endpoint.reason };
        let response: Response;
        try {
            response = await fetch(`http://127.0.0.1:${endpoint.port}/`, {
                method: "POST",
                headers: {
                    "authorization": `Bearer ${endpoint.token}`,
                    "content-type": "application/json",
                },
                body: JSON.stringify({ operation, payload }),
                signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())),
            });
        } catch (error) {
            // Nothing listens there yet, or no more: the endpoint file is about to change.
            if (isConnectionRefused(error)) return { reached: false, reason: error };
            throw new Error(
                `${this.name} did not answer ${operation} (a modal dialog may be waiting): ${String(error)}`,
                { cause: error },
            );
        }
        // Another process took the port of a window that is gone.
        if (response.status === 401) {
            return { reached: false, reason: new Error("the port has a new owner") };
        }
        const answer = (await response.json()) as { result?: unknown; error?: string };
        if (!response.ok) {
            throw new Error(answer.error ?? `${this.name} answered ${response.status}`);
        }
        return { reached: true, result: answer.result };
    }
}

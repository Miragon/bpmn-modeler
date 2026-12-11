import { cp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const RECORDER_SOURCES = fileURLToPath(new URL("../../recorder/", import.meta.url));
const ENDPOINT_FILE = "endpoint.json";
const delay = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Talks to the recorder extension of `recorder/` in a running window. */
export class RecorderClient {
    private constructor(readonly extensionPath: string) {}

    /** Copies the recorder into `root`, where the window started on it writes its endpoint. */
    static async install(root: string): Promise<RecorderClient> {
        const extensionPath = join(root, "recorder");
        await cp(RECORDER_SOURCES, extensionPath, { recursive: true });
        await rm(join(extensionPath, ENDPOINT_FILE), { force: true });
        return new RecorderClient(extensionPath);
    }

    async call<Result>(operation: string, payload: unknown = {}): Promise<Result> {
        const deadline = Date.now() + 30_000;
        for (;;) {
            const endpoint = await readFile(join(this.extensionPath, ENDPOINT_FILE), "utf8")
                .then((text) => JSON.parse(text) as { port: number; token: string })
                .catch(() => null);
            if (endpoint) {
                const response = await fetch(`http://127.0.0.1:${endpoint.port}/`, {
                    method: "POST",
                    headers: { authorization: `Bearer ${endpoint.token}` },
                    body: JSON.stringify({ operation, payload }),
                }).catch(() => null);
                if (response) {
                    const answer = (await response.json()) as { result?: Result; error?: string };
                    if (!response.ok) throw new Error(answer.error ?? `recorder answered ${response.status}`);
                    return answer.result as Result;
                }
            }
            if (Date.now() > deadline) throw new Error(`the soak recorder did not answer ${operation}`);
            await delay(200);
        }
    }
}

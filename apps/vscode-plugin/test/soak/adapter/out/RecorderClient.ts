import { cp, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { ENDPOINT_FILE, LoopbackClient } from "../../../smoke/support/loopbackClient";

const RECORDER_SOURCES = fileURLToPath(new URL("../../recorder/", import.meta.url));
const TIMEOUT_MS = 30_000;

/** Talks to the recorder extension of `recorder/` in a running window. */
export class RecorderClient {
    private constructor(private readonly client: LoopbackClient) {}

    get extensionPath(): string {
        return this.client.extensionPath;
    }

    /** Copies the recorder into `root`, where the window started on it writes its endpoint. */
    static async install(root: string): Promise<RecorderClient> {
        const extensionPath = join(root, "recorder");
        await cp(RECORDER_SOURCES, extensionPath, { recursive: true });
        await rm(join(extensionPath, ENDPOINT_FILE), { force: true });
        return new RecorderClient(
            new LoopbackClient(extensionPath, TIMEOUT_MS, "the soak recorder"),
        );
    }

    async call<Result>(operation: string, payload: unknown = {}): Promise<Result> {
        return (await this.client.call(operation, payload)) as Result;
    }
}

import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { AgentRecordSource } from "@miragon/bpmn-modeler-core";

export class NodeAgentRecords implements AgentRecordSource {
    readonly system: AgentRecordSource["system"] = {
        platform: process.platform,
        env: process.env,
        home: homedir(),
    };

    async fileNames(folder: string): Promise<readonly string[] | undefined> {
        return orUndefined(readdir(folder));
    }

    async readText(folder: string, name: string, maxBytes: number): Promise<string | undefined> {
        const path = join(folder, name);
        const file = await orUndefined(stat(path));
        if (!file?.isFile() || file.size > maxBytes) return undefined;
        return orUndefined(readFile(path, "utf8"));
    }

    async realPath(path: string): Promise<string | undefined> {
        return orUndefined(realpath(path));
    }
}

async function orUndefined<T>(read: Promise<T>): Promise<T | undefined> {
    return read.catch(() => undefined);
}

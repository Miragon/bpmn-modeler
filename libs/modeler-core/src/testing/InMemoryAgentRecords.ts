import { AgentRecordSource } from "../presence/port/AgentRecordSource";

/** An {@link AgentRecordSource} over one flat folder; every other path is its own real path. */
export class InMemoryAgentRecords implements AgentRecordSource {
    readonly system: AgentRecordSource["system"];
    readonly links = new Map<string, string>();
    /** Paths that no longer resolve, as those of a deleted file. */
    readonly missing = new Set<string>();
    rounds = 0;
    /** While set, listing the folder waits for it, as on a stuck network drive. */
    stuck: Promise<void> | undefined;

    private files: Map<string, string> | undefined;

    constructor(readonly folder = "/state/agents") {
        this.system = {
            platform: "linux",
            env: { DESIGNIQ_STATE_DIR: folder.replace(/\/agents$/, "") },
            home: "/home/kim",
        };
    }

    async fileNames(folder: string): Promise<readonly string[] | undefined> {
        this.rounds++;
        await this.stuck;
        return folder === this.folder && this.files ? [...this.files.keys()] : undefined;
    }

    async readText(folder: string, name: string, maxBytes: number): Promise<string | undefined> {
        const text = folder === this.folder ? this.files?.get(name) : undefined;
        return text === undefined || Buffer.byteLength(text) > maxBytes ? undefined : text;
    }

    async realPath(path: string): Promise<string | undefined> {
        return this.missing.has(path) ? undefined : (this.links.get(path) ?? path);
    }

    createFolder(): void {
        this.files ??= new Map();
    }

    writeFile(name: string, text: string): void {
        this.createFolder();
        this.files?.set(name, text);
    }

    removeFile(name: string): void {
        this.files?.delete(name);
    }
}

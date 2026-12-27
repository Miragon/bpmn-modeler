import { LoggerPort } from "../../kernel/port/hostPorts";
import {
    AgentDocument,
    AgentRecords,
    isRecordFile,
    MAX_RECORD_BYTES,
    recordedPaths,
    recordsFolderLine,
    resolvedPaths,
} from "../domain/agentRecords";
import { agentsFolder } from "../domain/design-iq-agents";
import { AgentRecordSource } from "../port/AgentRecordSource";

/** Reads the records of designIQ local, and logs which folder it reads. */
export class AgentRecordReader {
    private readonly folder: string | undefined;
    private loggedLine: string | undefined;

    constructor(
        private readonly source: AgentRecordSource,
        private readonly logger: LoggerPort,
    ) {
        this.folder = agentsFolder(source.system);
    }

    /** One round for all the documents; `previous` is what the round before found. */
    async read(documents: readonly AgentDocument[], previous: AgentRecords): Promise<AgentRecords> {
        const files = await this.recordFiles();
        const own = await this.resolve(
            documents.map(({ path }) => path),
            previous,
        );
        const recorded = recordedPaths(documents, { files, realPaths: own }, Date.now());
        return { files, realPaths: { ...(await this.resolve(recorded, previous)), ...own } };
    }

    private async recordFiles(): Promise<AgentRecords["files"]> {
        const { folder, source } = this;
        const names = folder === undefined ? undefined : await source.fileNames(folder);
        this.logOnce(recordsFolderLine(folder, names !== undefined));
        if (folder === undefined || names === undefined) return {};
        const texts = await Promise.all(
            names
                .filter(isRecordFile)
                .map(
                    async (name) =>
                        [name, await source.readText(folder, name, MAX_RECORD_BYTES)] as const,
                ),
        );
        return Object.fromEntries(
            texts.filter((entry): entry is [string, string] => entry[1] !== undefined),
        );
    }

    private async resolve(
        paths: readonly string[],
        previous: AgentRecords,
    ): Promise<AgentRecords["realPaths"]> {
        const found = await Promise.all(
            paths.map(async (path) => [path, await this.source.realPath(path)] as const),
        );
        return resolvedPaths(found, previous.realPaths);
    }

    private logOnce(line: string): void {
        if (line === this.loggedLine) return;
        this.loggedLine = line;
        this.logger.logInfo(line);
    }
}

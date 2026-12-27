import type { Peer } from "@miragon/bpmn-modeler-types/domain";

import { agentPaths, agentPeers } from "./design-iq-agents";

/** A document whose agents can be known: itself a file on disk, by the path its host opened. */
export interface AgentDocument {
    readonly scheme: "file";
    readonly path: string;
}

/** What one round of reading found. */
export interface AgentRecords {
    /** The record files by name. */
    readonly files: Readonly<Record<string, string>>;
    /** The real path of each document and of each file a record names. */
    readonly realPaths: Readonly<Record<string, string>>;
}

export const NO_AGENT_RECORDS: AgentRecords = { files: {}, realPaths: {} };

/** A larger record is not even read. */
export const MAX_RECORD_BYTES = 1_000_000;

/**
 * Takes the document's uri, not the scheme its handle reports: IntelliJ reports
 * `file` for an old revision too.
 */
export function agentDocument(uri: string, fsPath: string): AgentDocument | undefined {
    return uri.startsWith("file:") ? { scheme: "file", path: fsPath } : undefined;
}

export function isRecordFile(name: string): boolean {
    return name.endsWith(".json");
}

export function agentsOn(document: AgentDocument, records: AgentRecords, now: number): Peer[] {
    return agentPeers({ ...records, now, document });
}

/** The paths {@link agentsOn} needs a real path for, once the documents' own are known. */
export function recordedPaths(
    documents: readonly AgentDocument[],
    records: AgentRecords,
    now: number,
): string[] {
    return [...new Set(documents.flatMap((document) => agentPaths({ ...records, now, document })))];
}

/** A path that stops resolving keeps its last real path, as while a save replaces the file. */
export function resolvedPaths(
    found: readonly (readonly [path: string, realPath: string | undefined])[],
    previous: AgentRecords["realPaths"],
): AgentRecords["realPaths"] {
    const realPaths: Record<string, string> = {};
    for (const [path, realPath] of found) {
        const known = realPath ?? previous[path];
        if (known !== undefined) realPaths[path] = known;
    }
    return realPaths;
}

/** The log's line that tells why no agent shows. */
export function recordsFolderLine(folder: string | undefined, exists: boolean): string {
    if (folder === undefined) {
        return "Local agents are not shown: there is no home folder to read them from.";
    }
    return `Local agents are read from ${folder}${exists ? "." : ", which does not exist yet."}`;
}

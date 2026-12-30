import type { agentsFolder } from "../domain/design-iq-agents";

/**
 * The host's file system as far as the records of local agents need it. It only
 * reads. No method rejects: what cannot be read is `undefined`.
 */
export interface AgentRecordSource {
    /** What decides where designIQ local keeps the records. */
    readonly system: Parameters<typeof agentsFolder>[0];

    /** The names in the folder, in any order; `undefined` when there is no such folder. */
    fileNames(folder: string): Promise<readonly string[] | undefined>;

    /** The text of a file, read only when it holds at most `maxBytes`. */
    readText(folder: string, name: string, maxBytes: number): Promise<string | undefined>;

    /**
     * The path as the file system spells it, links followed: `fs.promises.realpath`,
     * not `fs.realpathSync`, which keeps the caller's letter case on Windows.
     */
    realPath(path: string): Promise<string | undefined>;
}

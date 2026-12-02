import type { CommitRecord, FileAtCommit, FileChange } from "../domain/commitHistory";

export interface CommitHistory {
    /** Newest first; throws when a shallow clone holds fewer than `depth`. */
    firstParentCommits(repoRoot: string, commit: string, depth: number): readonly CommitRecord[];
    /** The working tree's tracked changes against `commit`. */
    changesSince(repoRoot: string, commit: string): readonly FileChange[];
    /** `to`'s files against `from`'s. */
    changesBetween(repoRoot: string, from: string, to: string): readonly FileChange[];
    /** Each file's text at its commit, in order; throws when a commit holds no such file. */
    fileTexts(repoRoot: string, files: readonly FileAtCommit[]): readonly string[];
}

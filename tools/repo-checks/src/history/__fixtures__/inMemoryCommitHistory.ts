import type { CommitRecord, FileAtCommit, FileChange } from "../domain/commitHistory";
import type { CommitHistory } from "../port/CommitHistory";
import { fileTextOf } from "./inMemoryFileTexts";

/** A base on the default branch: no change between any two commits. */
export class InMemoryCommitHistory implements CommitHistory {
    readonly requests: { repoRoot: string; commit: string; depth: number }[] = [];
    readonly changeRequests: { repoRoot: string; commit: string }[] = [];
    readonly textRequests: (readonly FileAtCommit[])[] = [];

    /** `texts` is keyed by `<commit>:<path>`. */
    constructor(
        private readonly records: readonly CommitRecord[],
        private readonly change: readonly FileChange[] = [],
        private readonly texts: Readonly<Record<string, string>> = {},
    ) {}

    firstParentCommits(repoRoot: string, commit: string, depth: number): readonly CommitRecord[] {
        this.requests.push({ repoRoot, commit, depth });
        return this.records.slice(0, depth);
    }

    changesSince(repoRoot: string, commit: string): readonly FileChange[] {
        this.changeRequests.push({ repoRoot, commit });
        return this.change;
    }

    changesBetween(): readonly FileChange[] {
        return [];
    }

    fileTexts(_repoRoot: string, files: readonly FileAtCommit[]): readonly string[] {
        this.textRequests.push(files);
        return files.map((file) => fileTextOf(this.texts, file));
    }
}

import { git, readBlobs } from "../../../fitness/adapter/out/git";
import type { CommitRecord, FileAtCommit, FileChange } from "../../domain/commitHistory";
import type { CommitHistory } from "../../port/CommitHistory";

const RECORD_START = "\x01";

// Pinned so the user's git config (`diff.renames`, `diff.renameLimit`, `log.showSignature`)
// cannot change which renames are followed or what the output holds.
const LOG_ARGS = [
    "log",
    "--first-parent",
    "--diff-merges=first-parent",
    "-M",
    "-l0",
    "--name-status",
    "-z",
    "--no-ext-diff",
    "--no-show-signature",
    `--format=${RECORD_START}%H%x00%s%x00`,
];

// Pinned likewise; `--no-relative` keeps paths at the repository root under `diff.relative`.
const DIFF_ARGS = ["diff", "-M", "-l0", "--name-status", "-z", "--no-ext-diff", "--no-relative"];

export class GitCommitHistory implements CommitHistory {
    firstParentCommits(repoRoot: string, commit: string, depth: number): readonly CommitRecord[] {
        const records = git(repoRoot, [...LOG_ARGS, `--max-count=${depth}`, commit, "--"])
            .split(RECORD_START)
            .slice(1)
            .map(parseRecord);
        if (
            records.length < depth &&
            git(repoRoot, ["rev-parse", "--is-shallow-repository"]).trim() === "true"
        ) {
            throw new Error(
                `this shallow clone holds ${records.length} of the ${depth} first-parent commits needed; run git fetch --unshallow`,
            );
        }
        return records;
    }

    changesSince(repoRoot: string, commit: string): readonly FileChange[] {
        return parseNameStatus(git(repoRoot, [...DIFF_ARGS, commit, "--"]).split("\0"));
    }

    changesBetween(repoRoot: string, from: string, to: string): readonly FileChange[] {
        return parseNameStatus(git(repoRoot, [...DIFF_ARGS, from, to, "--"]).split("\0"));
    }

    fileTexts(repoRoot: string, files: readonly FileAtCommit[]): readonly string[] {
        return readBlobs(
            repoRoot,
            files.map(({ commit, path }) => `${commit}:${path}`),
        );
    }
}

function parseRecord(record: string): CommitRecord {
    const [commit, subject, ...fields] = record.split("\0");
    return { commit, subject, changes: parseNameStatus(fields) };
}

function parseNameStatus(fields: readonly string[]): FileChange[] {
    const tokens = fields.map((field) => field.replace(/^\n/, "")).filter((field) => field !== "");
    const changes: FileChange[] = [];
    for (let index = 0; index < tokens.length;) {
        const status = tokens[index];
        if (status.startsWith("R")) {
            changes.push({
                kind: "renamed",
                previousPath: tokens[index + 1],
                path: tokens[index + 2],
            });
            index += 3;
        } else {
            changes.push({ kind: kindOf(status), path: tokens[index + 1] });
            index += 2;
        }
    }
    return changes;
}

function kindOf(status: string): Exclude<FileChange["kind"], "renamed"> {
    if (status === "A") {
        return "added";
    }
    return status === "D" ? "deleted" : "modified";
}

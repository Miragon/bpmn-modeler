/** First-parent commits, one squash-merged PR each; a count, not a date, as the older history's dates were rewritten. */
export const HISTORY_WINDOW = 924;
/** The commit after the window proves its oldest commit has a parent to diff against. */
export const HISTORY_WINDOW_READ_DEPTH = HISTORY_WINDOW + 1;

export type FileChange =
    | { readonly kind: "added" | "modified" | "deleted"; readonly path: string }
    | { readonly kind: "renamed"; readonly path: string; readonly previousPath: string };

export interface CommitRecord {
    readonly commit: string;
    readonly subject: string;
    readonly changes: readonly FileChange[];
}

export interface FileAtCommit {
    readonly commit: string;
    readonly path: string;
}

export interface Changeset {
    readonly commit: string;
    readonly subject: string;
    /** Sorted; a file that no longer exists is dropped. */
    readonly paths: readonly string[];
}

export function changesetsAtTodaysPaths(
    commitsNewestFirst: readonly CommitRecord[],
    todaysFiles: Iterable<string>,
): Changeset[] {
    const todaysPaths = todaysPathsByCommit(commitsNewestFirst, todaysFiles);
    return commitsNewestFirst.map(({ commit, subject }, index) => ({
        commit,
        subject,
        paths: [...new Set(todaysPaths[index].values())].sort(),
    }));
}

/**
 * Per commit, each path it changed mapped to that file's path today; a file that no longer exists
 * is dropped. Each change resolves against the paths as they stood after its commit. Rename
 * sources are mapped last, so a swap or a path re-added in the same commit keeps the right history.
 */
export function todaysPathsByCommit(
    commitsNewestFirst: readonly CommitRecord[],
    todaysFiles: Iterable<string>,
): ReadonlyMap<string, string>[] {
    const todaysPathOf = new Map([...todaysFiles].map((path) => [path, path]));
    return commitsNewestFirst.map(({ changes }) => {
        const paths = new Map<string, string>();
        const renameSources: [string, string][] = [];
        for (const change of changes) {
            const todaysPath = todaysPathOf.get(change.path);
            if (todaysPath !== undefined) {
                paths.set(change.path, todaysPath);
                if (change.kind === "renamed") {
                    renameSources.push([change.previousPath, todaysPath]);
                }
            }
        }
        for (const change of changes) {
            if (change.kind === "added" || change.kind === "renamed") {
                todaysPathOf.delete(change.path);
            }
        }
        for (const [previousPath, todaysPath] of renameSources) {
            todaysPathOf.set(previousPath, todaysPath);
        }
        return paths;
    });
}

export type HistoryWindow =
    | { readonly kind: "window"; readonly commits: readonly CommitRecord[] }
    | { readonly kind: "tooShort"; readonly reason: string };

export function historyWindow(commitsNewestFirst: readonly CommitRecord[]): HistoryWindow {
    if (commitsNewestFirst.length < HISTORY_WINDOW_READ_DEPTH) {
        return {
            kind: "tooShort",
            reason: `${commitsNewestFirst.length} first-parent commits reach back from here; the window needs ${HISTORY_WINDOW} and the parent of the oldest`,
        };
    }
    return { kind: "window", commits: commitsNewestFirst.slice(0, HISTORY_WINDOW) };
}

// Not the PR title, which only CI knows, so a branch always counts, even one whose squash would not.
const BRANCH_CHANGE = "branch";
const BASE_BRANCH_CHANGE = "base branch";

function withChangeInFront(
    name: string,
    windowNewestFirst: readonly CommitRecord[],
    change: readonly FileChange[],
): readonly CommitRecord[] {
    if (change.length === 0) {
        return windowNewestFirst;
    }
    return [{ commit: name, subject: name, changes: change }, ...windowNewestFirst];
}

/**
 * The branch counts as the one squashed commit it lands as. Every base commit stays, so no row
 * moves because the window slid.
 */
export function withBranchAsOneChange(
    baseWindowNewestFirst: readonly CommitRecord[],
    branchChange: readonly FileChange[],
): readonly CommitRecord[] {
    return withChangeInFront(BRANCH_CHANGE, baseWindowNewestFirst, branchChange);
}

/**
 * A stacked PR's base branch counts as the one squashed commit it lands as on the default branch,
 * so its commits push none of the default branch's window out.
 */
export function withBaseBranchAsOneChange(
    defaultBranchWindowNewestFirst: readonly CommitRecord[],
    baseBranchChange: readonly FileChange[],
): readonly CommitRecord[] {
    return withChangeInFront(BASE_BRANCH_CHANGE, defaultBranchWindowNewestFirst, baseBranchChange);
}

// Release, dependency and formatting commits touch many files for no shared reason.
const MECHANICAL_SUBJECT = /^(chore\((deps|main|format)\)|style(\([^)]*\))?)!?:/;

/** The commit kinds `MECHANICAL_SUBJECT` matches, worded for a function's limits. */
export const MECHANICAL_COMMIT_KINDS = "chore(deps), chore(main), chore(format) or style";

export function isMechanicalCommit(subject: string): boolean {
    return MECHANICAL_SUBJECT.test(subject);
}

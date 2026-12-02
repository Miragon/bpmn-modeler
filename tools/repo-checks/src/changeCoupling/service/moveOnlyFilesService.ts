import type { FileAtCommit, FileChange } from "../../history/domain/commitHistory";
import type { CommitHistory } from "../../history/port/CommitHistory";
import type { ReplayedCommit } from "../domain/missedPartnerReplay";
import { moveOnlyFiles, scriptsToCompare } from "../domain/moveOnlyChanges";
import type { ScriptSources } from "../port/ScriptSources";

export interface MoveOnlyPorts {
    readonly history: CommitHistory;
    readonly scripts: ScriptSources;
}

/** The working tree's change against `changeBase`: its scripts at the base come from git, at the head from the working tree. */
export function moveOnlyFilesOfWorkingTree(
    { history, scripts }: MoveOnlyPorts,
    repoRoot: string,
    changeBase: string,
    change: readonly FileChange[],
): ReadonlySet<string> {
    const compared = scriptsToCompare(change);
    const heads = scripts.readWorkingTree(
        repoRoot,
        compared.map(({ path }) => path),
    );
    const baseFiles = compared.flatMap(({ basePath }) =>
        basePath === undefined ? [] : [{ commit: changeBase, path: basePath }],
    );
    const textOf = textsByFile(history, repoRoot, baseFiles);
    return moveOnlyFiles(
        compared.map(({ path, basePath }, index) => ({
            path,
            base:
                basePath === undefined
                    ? undefined
                    : scripts.parse(basePath, textOf(changeBase, basePath)),
            head: heads[index],
        })),
    );
}

/** Per commit, the files its change against its parent only moved code out of; all texts in one read. */
export function moveOnlyFilesOfCommits(
    { history, scripts }: MoveOnlyPorts,
    repoRoot: string,
    commits: readonly ReplayedCommit[],
): Map<string, ReadonlySet<string>> {
    const compared = commits.map((commit) => ({
        commit,
        scripts: scriptsToCompare(commit.changes),
    }));
    const textOf = textsByFile(
        history,
        repoRoot,
        compared.flatMap(({ commit, scripts: toCompare }) =>
            toCompare.flatMap(({ path, basePath }) => [
                { commit: commit.commit, path },
                ...(basePath === undefined ? [] : [{ commit: commit.parent, path: basePath }]),
            ]),
        ),
    );
    return new Map(
        compared.map(({ commit, scripts: toCompare }) => [
            commit.commit,
            moveOnlyFiles(
                toCompare.map(({ path, basePath }) => ({
                    path,
                    base:
                        basePath === undefined
                            ? undefined
                            : scripts.parse(basePath, textOf(commit.parent, basePath)),
                    head: scripts.parse(path, textOf(commit.commit, path)),
                })),
            ),
        ]),
    );
}

function textsByFile(
    history: CommitHistory,
    repoRoot: string,
    files: readonly FileAtCommit[],
): (commit: string, path: string) => string {
    const texts = history.fileTexts(repoRoot, files);
    const textByKey = new Map(
        files.map(({ commit, path }, index) => [`${commit}:${path}`, texts[index]]),
    );
    return (commit, path) => textByKey.get(`${commit}:${path}`) as string;
}

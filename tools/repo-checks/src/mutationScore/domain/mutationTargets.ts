import { compareText } from "../../fitness/domain/finding";
import type { GlobList } from "./globList";

export interface MutationWorkspace {
    readonly dir: string;
}

export interface MutationTarget extends MutationWorkspace {
    /** The dir as a workflow artifact name may hold it. */
    readonly slug: string;
}

export interface MutationScope {
    /** The files Stryker mutates, relative to the workspace it runs in. */
    readonly mutated: GlobList;
    /** The files outside every workspace that every mutation run reads. */
    readonly sharedFiles: GlobList;
}

function holds(workspace: MutationWorkspace, path: string): boolean {
    return path.startsWith(`${workspace.dir}/`);
}

/** Every workspace with a file Stryker would mutate, by dir. */
export function mutationTargets(
    workspaces: readonly MutationWorkspace[],
    trackedFiles: readonly string[],
    mutated: GlobList,
): MutationTarget[] {
    return workspaces
        .filter((workspace) =>
            trackedFiles.some(
                (path) =>
                    holds(workspace, path) && mutated.matches(path.slice(workspace.dir.length + 1)),
            ),
        )
        .map(({ dir }) => ({ dir, slug: dir.replaceAll("/", "-") }))
        .sort((left, right) => compareText(left.dir, right.dir));
}

export function changedMutationTargets(
    targets: readonly MutationTarget[],
    workspaces: readonly MutationWorkspace[],
    changedFiles: readonly string[],
    sharedFiles: GlobList,
): MutationTarget[] {
    const changesEveryRun = changedFiles.some(
        (path) =>
            !workspaces.some((workspace) => holds(workspace, path)) && sharedFiles.matches(path),
    );
    if (changesEveryRun) {
        return [...targets];
    }
    return targets.filter((target) => changedFiles.some((path) => holds(target, path)));
}

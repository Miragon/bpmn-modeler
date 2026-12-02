import { compareText } from "../../fitness/domain/finding";

export interface MutationWorkspace {
    readonly dir: string;
}

export interface MutationTarget extends MutationWorkspace {
    /** The dir as a workflow artifact name may hold it. */
    readonly slug: string;
}

// The files the root stryker.config.mjs mutates: src/**/domain/**/*.ts without specs.
const MUTATED_FILE = /^src\/(?:.+\/)?domain\/.+(?<!\.spec|\.test)\.ts$/;

function holds(workspace: MutationWorkspace, path: string): boolean {
    return path.startsWith(`${workspace.dir}/`);
}

/** Every workspace with a file Stryker would mutate, by dir. */
export function mutationTargets(
    workspaces: readonly MutationWorkspace[],
    trackedFiles: readonly string[],
): MutationTarget[] {
    return workspaces
        .filter((workspace) =>
            trackedFiles.some(
                (path) =>
                    holds(workspace, path) &&
                    MUTATED_FILE.test(path.slice(workspace.dir.length + 1)),
            ),
        )
        .map(({ dir }) => ({ dir, slug: dir.replaceAll("/", "-") }))
        .sort((left, right) => compareText(left.dir, right.dir));
}

/** A file outside every workspace (a root config, the workflow) may change every run. */
export function changedMutationTargets(
    targets: readonly MutationTarget[],
    workspaces: readonly MutationWorkspace[],
    changedFiles: readonly string[],
): MutationTarget[] {
    if (changedFiles.some((path) => !workspaces.some((workspace) => holds(workspace, path)))) {
        return [...targets];
    }
    return targets.filter((target) => changedFiles.some((path) => holds(target, path)));
}

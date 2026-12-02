import type { MutationScope, MutationWorkspace } from "../domain/mutationTargets";

export interface MutationSources {
    workspaces(repoRoot: string): readonly MutationWorkspace[];
    trackedFiles(repoRoot: string): readonly string[];
    /** The files that differ between the base and the checked-out commit, a move as both paths. */
    changedFiles(repoRoot: string, base: string): readonly string[];
    mutationScope(repoRoot: string): MutationScope;
}

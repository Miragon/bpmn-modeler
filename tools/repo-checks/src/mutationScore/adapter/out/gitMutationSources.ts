import { readWorkspaces } from "@miragon/architecture-testing";

import { git, trackedFiles } from "../../../fitness/adapter/out/git";
import type { MutationWorkspace } from "../../domain/mutationTargets";
import type { MutationSources } from "../../port/MutationSources";

export class GitMutationSources implements MutationSources {
    workspaces(repoRoot: string): readonly MutationWorkspace[] {
        return readWorkspaces(repoRoot).map(({ dir }) => ({ dir }));
    }

    trackedFiles(repoRoot: string): readonly string[] {
        return trackedFiles(repoRoot);
    }

    changedFiles(repoRoot: string, base: string): readonly string[] {
        return git(repoRoot, ["diff", "--name-only", "--no-renames", "-z", base, "HEAD"])
            .split("\0")
            .filter((path) => path !== "");
    }
}

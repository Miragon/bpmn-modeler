import { readWorkspaces } from "@miragon/architecture-testing";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, matchesGlob } from "node:path";

import { git, trackedFiles } from "../../../fitness/adapter/out/git";
import { type GlobMatch, GlobList } from "../../domain/globList";
import type { MutationScope, MutationWorkspace } from "../../domain/mutationTargets";
import type { MutationSources } from "../../port/MutationSources";

const STRYKER_CONFIG = "stryker.config.mjs";
// Read by every mutation run beside the root files every Vitest target reads.
const MUTATION_RUN_FILES = [STRYKER_CONFIG, ".github/workflows/mutation.yml", "yarn.lock"];

// Node's matcher follows the same glob rules as Stryker's, which reads `mutate`.
const nodeGlobMatch: GlobMatch = (glob, path) => matchesGlob(path, glob);

function strykerMutateGlobs(repoRoot: string): readonly string[] {
    // The CLI is synchronous, and a static import would leave the workspace's source tree.
    const config: unknown = createRequire(join(repoRoot, "package.json"))(`./${STRYKER_CONFIG}`);
    const mutate = (config as { default?: { mutate?: unknown } }).default?.mutate;
    if (!Array.isArray(mutate) || !mutate.every((glob) => typeof glob === "string")) {
        throw new Error(`${STRYKER_CONFIG} has no mutate globs`);
    }
    return mutate;
}

function vitestGlobalFiles(repoRoot: string): readonly string[] {
    const registry = JSON.parse(
        readFileSync(join(repoRoot, ".github/vitest-targets.json"), "utf8"),
    ) as { global?: readonly string[] };
    return registry.global ?? [];
}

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

    mutationScope(repoRoot: string): MutationScope {
        return {
            mutated: new GlobList(strykerMutateGlobs(repoRoot), nodeGlobMatch),
            sharedFiles: new GlobList(
                [...vitestGlobalFiles(repoRoot), ...MUTATION_RUN_FILES],
                nodeGlobMatch,
            ),
        };
    }
}

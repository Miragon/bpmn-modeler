import type { MutationRun } from "../domain/mutationRun";
import type { MutationScope, MutationWorkspace } from "../domain/mutationTargets";
import type { MutationRuns } from "../port/MutationRuns";
import type { MutationRunWriter } from "../port/MutationRunWriter";
import type { MutationSources } from "../port/MutationSources";
import type { StrykerReports } from "../port/StrykerReports";

export class InMemoryMutationRuns implements MutationRuns {
    constructor(
        private readonly runs: readonly MutationRun[],
        private readonly chain: readonly string[],
    ) {}

    storedRuns(): readonly MutationRun[] {
        return this.runs;
    }

    firstParentChain(_repoRoot: string, commit: string): readonly string[] {
        return this.chain.slice(Math.max(this.chain.indexOf(commit), 0));
    }
}

export class InMemoryStrykerReports implements StrykerReports {
    constructor(private readonly byPath: Readonly<Record<string, unknown>>) {}

    read(path: string): unknown {
        return this.byPath[path];
    }
}

export class InMemoryMutationRunWriter implements MutationRunWriter {
    readonly written: MutationRun[] = [];

    write(run: MutationRun): void {
        this.written.push(run);
    }
}

export class InMemoryMutationSources implements MutationSources {
    constructor(
        private readonly workspaceList: readonly MutationWorkspace[],
        private readonly tracked: readonly string[],
        private readonly changedSince: Readonly<Record<string, readonly string[]>>,
        private readonly scope: MutationScope,
    ) {}

    workspaces(): readonly MutationWorkspace[] {
        return this.workspaceList;
    }

    trackedFiles(): readonly string[] {
        return this.tracked;
    }

    changedFiles(_repoRoot: string, base: string): readonly string[] {
        return this.changedSince[base] ?? [];
    }

    mutationScope(): MutationScope {
        return this.scope;
    }
}

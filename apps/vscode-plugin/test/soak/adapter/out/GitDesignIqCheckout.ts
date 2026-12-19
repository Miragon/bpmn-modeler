import {
    type DesignIqStateSpec,
    fetchRefspecOf,
    type MergeItem,
    mergeItemLabel,
} from "../../domain/designIqState";
import type { DesignIqFacts } from "../../domain/summaryText";
import { runCommand } from "./processes";

type PreparedFacts = Omit<DesignIqFacts, "extensionVersion" | "nodeVersion">;

export interface PreparedState {
    readonly directory: string;
    readonly facts: PreparedFacts;
}

export class MergeConflict extends Error {
    constructor(
        readonly item: string,
        readonly ref: string,
        readonly files: readonly string[],
    ) {
        super(
            `Conflict merging ${item} onto ${ref}: ${files.join(", ") || "(no file named)"}. Resolve it in a local branch of your checkout and pass that ref as --state.`,
        );
    }
}

/**
 * Builds a designIQ state in the user's checkout: fetches into FETCH_HEAD
 * only, merges in a detached worktree, and never writes to a remote.
 */
export class GitDesignIqCheckout {
    constructor(
        private readonly checkout: string,
        private readonly remote: string,
        private readonly log: (line: string) => void,
    ) {}

    async prepare(
        stateSpec: string,
        spec: DesignIqStateSpec,
        directory: string,
    ): Promise<PreparedState> {
        if (spec.kind === "checkout") {
            const commit = await this.git(this.checkout, "rev-parse", "HEAD");
            const dirty =
                (await this.git(this.checkout, "status", "--porcelain", "--untracked-files=no")) !==
                "";
            return {
                directory: this.checkout,
                facts: {
                    stateSpec,
                    baseRef: null,
                    baseCommit: commit,
                    baseDescribe: null,
                    merged: [],
                    commit,
                    dirty,
                },
            };
        }
        const baseCommit = await this.resolveRef(spec.ref);
        const baseDescribe = await this.git(
            this.checkout,
            "describe",
            "--tags",
            "--always",
            baseCommit,
        ).catch(() => null);
        await this.git(this.checkout, "worktree", "add", "--detach", directory, baseCommit);
        const merged: { label: string; commit: string }[] = [];
        for (const item of spec.mergeItems) {
            const commit = await this.fetch(fetchRefspecOf(item));
            await this.merge(directory, item, spec.ref, commit);
            merged.push({ label: mergeItemLabel(item), commit });
        }
        return {
            directory,
            facts: {
                stateSpec,
                baseRef: spec.ref,
                baseCommit,
                baseDescribe,
                merged,
                commit: await this.git(directory, "rev-parse", "HEAD"),
                dirty: false,
            },
        };
    }

    async remove(directory: string): Promise<void> {
        await this.git(this.checkout, "worktree", "remove", "--force", directory).catch(
            () => undefined,
        );
        await this.git(this.checkout, "worktree", "prune").catch(() => undefined);
    }

    /** A ref as the remote has it; a local branch can be stale. Falls back to a local ref or commit. */
    private async resolveRef(ref: string): Promise<string> {
        try {
            return await this.fetch(ref);
        } catch (error) {
            const local = await this.git(
                this.checkout,
                "rev-parse",
                "--verify",
                `${ref}^{commit}`,
            ).catch(() => null);
            if (local === null) throw error;
            this.log(
                `designIQ: ${ref} is not on ${this.remote}; using the local ${ref} at ${local.slice(0, 7)}`,
            );
            return local;
        }
    }

    private async fetch(refspec: string): Promise<string> {
        await this.git(this.checkout, "fetch", "--no-tags", "--quiet", this.remote, refspec);
        return this.git(this.checkout, "rev-parse", "FETCH_HEAD");
    }

    private async merge(
        directory: string,
        item: MergeItem,
        ref: string,
        commit: string,
    ): Promise<void> {
        try {
            await this.git(
                directory,
                "-c",
                "commit.gpgsign=false",
                "-c",
                "user.name=real-chain-soak",
                "-c",
                "user.email=soak@localhost",
                "merge",
                "--no-edit",
                commit,
            );
        } catch {
            const files = (
                await this.git(directory, "diff", "--name-only", "--diff-filter=U").catch(() => "")
            )
                .split("\n")
                .filter(Boolean);
            await this.git(directory, "merge", "--abort").catch(() => undefined);
            throw new MergeConflict(mergeItemLabel(item), ref, files);
        }
    }

    private git(directory: string, ...args: string[]): Promise<string> {
        return runCommand("git", ["-C", directory, ...args]);
    }
}

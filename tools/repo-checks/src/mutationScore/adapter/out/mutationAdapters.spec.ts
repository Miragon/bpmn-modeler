import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { TempGitRepository } from "../../../fitness/__fixtures__/tempGitRepository";
import { git } from "../../../fitness/adapter/out/git";
import { type MutationRun, serializeMutationRun } from "../../domain/mutationRun";
import { GitMutationRuns } from "./gitMutationRuns";
import { GitMutationSources } from "./gitMutationSources";
import { MutationRunDirectory } from "./mutationRunDirectory";
import { StrykerReportFile } from "./strykerReportFile";

let repository: TempGitRepository;

beforeEach(() => {
    repository = new TempGitRepository();
});

afterEach(() => {
    repository.remove();
});

function run(runId: string, commit: string): MutationRun {
    return {
        schemaVersion: 1,
        runId,
        commit,
        contexts: { "libs/modeler-core/src/kernel/domain": { detected: 1, undetected: 0 } },
    };
}

describe("the stored mutation runs", () => {
    it("reads every run on the data branch and the whole first-parent chain", () => {
        const first = repository.commit("a.ts", "1");
        const second = repository.commit("a.ts", "2");
        repository.publishDataBranch("refs/remotes/origin/fitness-history", {
            "mutation/41.json": serializeMutationRun(run("41", first)),
            "mutation/42.json": serializeMutationRun(run("42", second)),
            "snapshots/x.json": "{}",
        });
        const runs = new GitMutationRuns();

        expect(runs.storedRuns(repository.root)).toEqual([run("41", first), run("42", second)]);
        expect(runs.firstParentChain(repository.root, second)).toEqual([second, first]);
    });

    it("reads none when the branch was never fetched", () => {
        repository.commit("a.ts", "1");

        expect(new GitMutationRuns().storedRuns(repository.root)).toEqual([]);
    });
});

describe("the mutation sources", () => {
    it("read the workspace dirs, the tracked files and a move since a base as both paths", () => {
        repository.write("package.json", JSON.stringify({ workspaces: ["libs/*"] }));
        repository.write("libs/a/package.json", JSON.stringify({ name: "a" }));
        repository.write("libs/b/package.json", JSON.stringify({ name: "b" }));
        const base = repository.commit("libs/a/src/domain/rule.ts", "export const a = 1;\n");
        repository.git("rm", "--quiet", "libs/a/src/domain/rule.ts");
        repository.commit("libs/b/src/domain/rule.ts", "export const a = 1;\n");
        const sources = new GitMutationSources();

        expect(sources.workspaces(repository.root)).toEqual([
            { dir: "libs/a" }, { dir: "libs/b" }
        ]);
        expect(sources.trackedFiles(repository.root)).toContain("libs/b/src/domain/rule.ts");
        expect([...sources.changedFiles(repository.root, base)].sort()).toEqual([
            "libs/a/src/domain/rule.ts",
            "libs/b/src/domain/rule.ts",
        ]);
    });
});

describe("the mutation scope", () => {
    it("reads the mutate globs of the root Stryker config and the files every run reads", () => {
        repository.write(
            "stryker.config.mjs",
            'export default { mutate: ["src/**/domain/**/*.ts", "!src/**/*.spec.ts"] };\n',
        );
        repository.write(
            ".github/vitest-targets.json",
            JSON.stringify({ global: ["vitest.shared.ts", ".github/actions/setup/**"] }),
        );
        const scope = new GitMutationSources().mutationScope(repository.root);

        expect(scope.mutated.matches("src/a/domain/rule.ts")).toBe(true);
        expect(scope.mutated.matches("src/a/domain/rule.spec.ts")).toBe(false);
        expect(
            [
                "vitest.shared.ts",
                ".github/actions/setup/action.yml",
                "stryker.config.mjs",
                ".github/workflows/mutation.yml",
                "yarn.lock",
                "AGENTS.md",
            ].filter((path) => scope.sharedFiles.matches(path)),
        ).toEqual([
            "vitest.shared.ts",
            ".github/actions/setup/action.yml",
            "stryker.config.mjs",
            ".github/workflows/mutation.yml",
            "yarn.lock",
        ]);
    });

    it("reads this repository's Stryker config from any directory", () => {
        const scope = new GitMutationSources().mutationScope(
            git(__dirname, ["rev-parse", "--show-toplevel"]).trim(),
        );

        expect(scope.mutated.matches("src/kernel/domain/rule.ts")).toBe(true);
        expect(scope.mutated.matches("src/kernel/domain/rule.spec.ts")).toBe(false);
        expect(scope.sharedFiles.matches("vitest.shared.ts")).toBe(true);
        expect(scope.sharedFiles.matches("AGENTS.md")).toBe(false);
    });
});

describe("the mutation run directory", () => {
    it("writes a run where the data branch keeps it", () => {
        new MutationRunDirectory(repository.root).write(run("7", "abc"));

        expect(readFileSync(join(repository.root, "mutation/7.json"), "utf8")).toBe(
            serializeMutationRun(run("7", "abc")),
        );
    });
});

describe("the Stryker report file", () => {
    let dir: string;

    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), "fitness-spec-stryker-"));
    });

    afterEach(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    it("reads a report, nothing for a missing one, and fails on one that is no JSON", () => {
        writeFileSync(join(dir, "mutation.json"), '{"files":{}}');
        writeFileSync(join(dir, "broken.json"), "{");
        const reports = new StrykerReportFile();

        expect(reports.read(join(dir, "mutation.json"))).toEqual({ files: {} });
        expect(reports.read(join(dir, "missing.json"))).toBeUndefined();
        expect(() => reports.read(join(dir, "broken.json"))).toThrow("is no JSON");
    });
});

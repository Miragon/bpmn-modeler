import { describe, expect, it } from "vitest";

import type { MutationRun } from "../../domain/mutationRun";
import type { MutationTarget } from "../../domain/mutationTargets";
import { type MutationUseCases, runMutationCli } from "./mutationCli";

const RECORDED: MutationRun = { schemaVersion: 1, runId: "7", commit: "abc", contexts: {} };
const TARGETS: MutationTarget[] = [{ dir: "apps/bpmn-webview", slug: "apps-bpmn-webview" }];

function run(args: readonly string[], overrides: Partial<MutationUseCases> = {}) {
    const calls: unknown[] = [];
    const output = { out: "", error: "" };
    const exitCode = runMutationCli(
        args,
        {
            record: (recorded) => {
                calls.push(recorded);
                return RECORDED;
            },
            summary: ({ workspaceDir, reportPath }) =>
                `summary of ${reportPath} in ${workspaceDir}\n`,
            targets: (base) => {
                calls.push({ base });
                return TARGETS;
            },
            ...overrides,
        },
        { out: (text) => (output.out += text), error: (text) => (output.error += text) },
    );
    return { exitCode, calls, ...output };
}

describe("the mutation command", () => {
    it("records a run from the report of each workspace", () => {
        const result = run([
            "record",
            "--report",
            "libs/modeler-core=core.json",
            "--report",
            "apps/bpmn-webview=webview.json",
            "--commit",
            "abc",
            "--run",
            "7",
            "--out",
            "/tmp/out",
        ]);

        expect(result).toMatchObject({
            exitCode: 0,
            out: "Recorded run 7 at abc\n",
            calls: [
                {
                    reports: [
                        { workspaceDir: "libs/modeler-core", reportPath: "core.json" },
                        { workspaceDir: "apps/bpmn-webview", reportPath: "webview.json" },
                    ],
                    commit: "abc",
                    runId: "7",
                    outDir: "/tmp/out",
                },
            ],
        });
    });

    it("prints the summary of a workspace's report", () => {
        expect(run(["summary", "--report", "libs/modeler-core=r.json"])).toMatchObject({
            exitCode: 0,
            out: "summary of r.json in libs/modeler-core\n",
        });
    });

    it.each([
        { case: "every target", args: ["targets"], base: undefined },
        { case: "the targets a change selects", args: ["targets", "--base", "abc"], base: "abc" },
    ])("prints $case as one line of JSON", ({ args, base }) => {
        expect(run(args)).toMatchObject({
            exitCode: 0,
            out: `${JSON.stringify(TARGETS)}\n`,
            calls: [{ base }],
        });
    });

    it.each([
        { case: "no command", args: [], problem: "needs record, summary or targets" },
        { case: "an unknown command", args: ["store"], problem: "unknown command store" },
        { case: "an extra argument", args: ["targets", "x"], problem: "unexpected argument x" },
        { case: "an unknown option", args: ["summary", "--force"], problem: "Unknown option" },
        {
            case: "a record without --run",
            args: ["record", "--report", "w=r", "--commit", "c", "--out", "o"],
            problem: "needs --run",
        },
        { case: "a summary without --report", args: ["summary"], problem: "needs --report" },
        {
            case: "a summary with --out",
            args: ["summary", "--report", "w=r", "--out", "o"],
            problem: "summary does not take --out",
        },
        {
            case: "a report without its workspace",
            args: ["summary", "--report", "r.json"],
            problem: "--report needs <workspace dir>=<report>, not r.json",
        },
        {
            case: "a summary of two reports",
            args: ["summary", "--report", "a=r", "--report", "b=s"],
            problem: "summary takes one --report",
        },
        {
            case: "targets with --report",
            args: ["targets", "--report", "a=r"],
            problem: "targets does not take --report",
        },
        {
            case: "a summary with --base",
            args: ["summary", "--report", "a=r", "--base", "abc"],
            problem: "summary does not take --base",
        },
    ])("is a usage error with $case", ({ args, problem }) => {
        const result = run(args);

        expect(result.exitCode).toBe(2);
        expect(result.error).toContain(problem);
        expect(result.error).toContain("usage: fitness mutation record");
    });

    it("exits 1 on broken input", () => {
        const result = run(["summary", "--report", "w=r.json"], {
            summary: () => {
                throw new Error("the Stryker report has no files");
            },
        });

        expect(result).toMatchObject({
            exitCode: 1,
            error: "fitness mutation: the Stryker report has no files\n",
        });
    });
});

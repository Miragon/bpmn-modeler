import { matchesGlob } from "node:path";
import { describe, expect, it } from "vitest";

import {
    InMemoryMutationRunWriter,
    InMemoryMutationSources,
    InMemoryStrykerReports,
} from "../__fixtures__/inMemoryMutationPorts";
import { GlobList } from "../domain/globList";
import {
    mutationTargetsToRun,
    recordMutationRun,
    summarizeMutationReport,
} from "./mutationRunService";

const globMatch = (glob: string, path: string): boolean => matchesGlob(path, glob);

const REPORT = {
    files: {
        "src/kernel/domain/a.ts": { mutants: [{ status: "Killed" }, { status: "Survived" }] },
    },
};
const WEBVIEW_REPORT = { files: { "src/domain/b.ts": { mutants: [{ status: "Killed" }] } } };

describe("recording a mutation run", () => {
    it("writes the tallies of every workspace's report under its run id", () => {
        const writer = new InMemoryMutationRunWriter();

        recordMutationRun(
            new InMemoryStrykerReports({ "core.json": REPORT, "webview.json": WEBVIEW_REPORT }),
            writer,
            {
                reports: [
                    { workspaceDir: "libs/modeler-core", reportPath: "core.json" },
                    { workspaceDir: "apps/bpmn-webview", reportPath: "webview.json" },
                ],
                commit: "abc",
                runId: "7",
            },
        );

        expect(writer.written).toEqual([
            {
                schemaVersion: 1,
                runId: "7",
                commit: "abc",
                contexts: {
                    "libs/modeler-core/src/kernel/domain": { detected: 1, undetected: 1 },
                    "apps/bpmn-webview/src/domain": { detected: 1, undetected: 0 },
                },
            },
        ]);
    });

    it("fails when a workspace's report is missing", () => {
        expect(() =>
            recordMutationRun(
                new InMemoryStrykerReports({ "core.json": REPORT }),
                new InMemoryMutationRunWriter(),
                {
                    reports: [
                        { workspaceDir: "libs/modeler-core", reportPath: "core.json" },
                        { workspaceDir: "apps/bpmn-webview", reportPath: "webview.json" },
                    ],
                    commit: "abc",
                    runId: "7",
                },
            ),
        ).toThrow("no Stryker report at webview.json");
    });
});

describe("summarizing a mutation report", () => {
    it("tables the report under its workspace", () => {
        const summary = summarizeMutationReport(new InMemoryStrykerReports({ "r.json": REPORT }), {
            workspaceDir: "libs/modeler-core",
            reportPath: "r.json",
        });

        expect(summary).toContain("## Mutation score of `libs/modeler-core` domain rules");
        expect(summary).toContain("| src/kernel/domain | 50.0% | 1 | 1 |");
    });

    it("says when the run wrote no report", () => {
        expect(
            summarizeMutationReport(new InMemoryStrykerReports({}), {
                workspaceDir: "libs/modeler-core",
                reportPath: "r.json",
            }),
        ).toBe("No mutation report at `r.json`.\n");
    });
});

describe("the mutation targets to run", () => {
    const sources = new InMemoryMutationSources(
        [{ dir: "libs/modeler-core" }, { dir: "apps/bpmn-webview" }],
        ["libs/modeler-core/src/kernel/domain/a.ts", "apps/bpmn-webview/src/domain/b.ts"],
        {
            main: ["apps/bpmn-webview/src/domain/b.ts"],
            config: ["stryker.config.mjs"],
            docs: ["AGENTS.md"],
        },
        {
            mutated: new GlobList(["src/**/domain/**/*.ts"], globMatch),
            sharedFiles: new GlobList(["stryker.config.mjs"], globMatch),
        },
    );

    it("are every target without a base", () => {
        expect(mutationTargetsToRun(sources, "/repo").map(({ dir }) => dir)).toEqual([
            "apps/bpmn-webview",
            "libs/modeler-core",
        ]);
    });

    it.each([
        { base: "main", selected: ["apps/bpmn-webview"] },
        { base: "config", selected: ["apps/bpmn-webview", "libs/modeler-core"] },
        { base: "docs", selected: [] },
    ])("are the targets the change since $base selects", ({ base, selected }) => {
        expect(mutationTargetsToRun(sources, "/repo", base).map(({ dir }) => dir)).toEqual(
            selected,
        );
    });
});

import { describe, expect, it } from "vitest";

import {
    InMemoryMutationRunWriter,
    InMemoryMutationSources,
    InMemoryStrykerReports,
} from "../__fixtures__/inMemoryMutationPorts";
import {
    mutationTargetsToRun,
    recordMutationRun,
    summarizeMutationReport,
} from "./mutationRunService";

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
        { main: ["apps/bpmn-webview/src/domain/b.ts"] },
    );

    it("are every target without a base", () => {
        expect(mutationTargetsToRun(sources, "/repo").map(({ dir }) => dir)).toEqual([
            "apps/bpmn-webview",
            "libs/modeler-core",
        ]);
    });

    it("are the targets the change since the base selects", () => {
        expect(mutationTargetsToRun(sources, "/repo", "main").map(({ dir }) => dir)).toEqual([
            "apps/bpmn-webview",
        ]);
    });
});

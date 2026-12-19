import { describe, expect, it } from "vitest";

import { strykerReport } from "../__fixtures__/strykerReports";
import { domainFolderTallies, mutationRunFromStrykerReports } from "./strykerReport";

const CORE = "libs/modeler-core";
const WEBVIEW = "apps/bpmn-webview";

describe("a mutation run from the Stryker reports of its workspaces", () => {
    it("tallies detected and undetected mutants per domain folder, as Stryker scores them", () => {
        const core = strykerReport({
            "src/deployment/domain/target.ts": ["Killed", "Timeout", "Survived", "Ignored"],
            "src/deployment/domain/auth/token.ts": ["NoCoverage", "CompileError"],
            "src/modeler/bpmn/domain/lint.ts": ["Killed"],
            "src/modeler/dmn/domain/empty.ts": ["Ignored"],
        });
        const webview = strykerReport({ "src/domain/cardRules.ts": ["Killed", "Survived"] });

        expect(
            mutationRunFromStrykerReports(
                [
                    { workspaceDir: CORE, report: core },
                    { workspaceDir: WEBVIEW, report: webview },
                ],
                "c1",
                "41384596015",
            ),
        ).toEqual({
            schemaVersion: 1,
            runId: "41384596015",
            commit: "c1",
            contexts: {
                "libs/modeler-core/src/deployment/domain": { detected: 2, undetected: 2 },
                "libs/modeler-core/src/modeler/bpmn/domain": { detected: 1, undetected: 0 },
                "libs/modeler-core/src/modeler/dmn/domain": { detected: 0, undetected: 0 },
                "apps/bpmn-webview/src/domain": { detected: 1, undetected: 1 },
            },
        });
    });

    it("refuses two reports of one workspace", () => {
        const report = strykerReport({ "src/domain/a.ts": ["Killed"] });

        expect(() =>
            mutationRunFromStrykerReports(
                [
                    { workspaceDir: WEBVIEW, report },
                    { workspaceDir: WEBVIEW, report },
                ],
                "c1",
                "1",
            ),
        ).toThrow("two reports of apps/bpmn-webview");
    });

    it("lists the undetected mutants of each domain folder for the summary", () => {
        const tallies = domainFolderTallies(
            strykerReport({ "src/kernel/domain/a.ts": ["Killed", "Survived", "NoCoverage"] }),
        );

        expect(tallies.get("src/kernel/domain")?.survivors).toEqual([
            "src/kernel/domain/a.ts:2 ConditionalExpression",
            "src/kernel/domain/a.ts:3 ConditionalExpression",
        ]);
    });

    it.each([
        { case: "no object", report: null, problem: "the Stryker report has no files" },
        {
            case: "no files",
            report: { schemaVersion: "1.0" },
            problem: "the Stryker report has no files",
        },
        {
            case: "a file outside a domain folder",
            report: strykerReport({ "src/kernel/service/a.ts": ["Killed"] }),
            problem: "src/kernel/service/a.ts is not in a domain folder under src/",
        },
        {
            case: "a file without mutants",
            report: { files: { "src/kernel/domain/a.ts": {} } },
            problem: "src/kernel/domain/a.ts has no mutants",
        },
        {
            case: "a mutant without status",
            report: { files: { "src/kernel/domain/a.ts": { mutants: [{}] } } },
            problem: "src/kernel/domain/a.ts has a mutant without status",
        },
    ])("is broken input with $case", ({ report, problem }) => {
        expect(() =>
            mutationRunFromStrykerReports([{ workspaceDir: CORE, report }], "c1", "1"),
        ).toThrow(problem);
    });
});

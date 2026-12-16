import type { SourceFile } from "@miragon/architecture-testing";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
    type CrossingSimResult,
    readResults,
    summaryMarkdown,
} from "../../../.github/scripts/crossing-sim-summary.mjs";
import { yarnRunSteps } from "./testing/workflowText";

const repoRoot = join(__dirname, "../../..");
const WORKFLOW_PATH = ".github/workflows/crossing-sim.yml";

function readRepoFile(path: string): SourceFile {
    return { path, text: readFileSync(join(repoRoot, path), "utf8") };
}

function result(overrides: Partial<CrossingSimResult> = {}): CrossingSimResult {
    return {
        config: "small-n4-P3s-ours-clustered",
        seed: 1,
        durationS: 61.7,
        wallS: 64,
        counts: {
            made: 20,
            lost: 2,
            sameLost: 1,
            adjacentLost: 1,
            differentLost: 0,
            silentLost: 0,
            coveredLost: 1,
            phantom: 0,
            partial: 0,
            canvasDrift: 0,
        },
        violations: [],
        undo: {
            importsPerMinute: 52.5,
            undoClearsPerMinute: 12.6,
            undoDepthAtEdit: { p50: 0, p90: 7 },
        },
        ...overrides,
    };
}

describe("summaryMarkdown", () => {
    it("sums each configuration's runs into one row", () => {
        const markdown = summaryMarkdown([
            result(),
            result({
                seed: 2,
                wallS: 70,
                counts: { ...result().counts, made: 30, lost: 1, sameLost: 1, adjacentLost: 0 },
                undo: {
                    importsPerMinute: 50.5,
                    undoClearsPerMinute: 10.6,
                    undoDepthAtEdit: { p50: 2, p90: 9 },
                },
            }),
        ]);

        expect(markdown).toContain(
            "| small-n4-P3s-ours-clustered | 2 | 0 | 50 | 3 (6.0 %) | 2 / 1 / 0 | 0 / 2 | 0 / 0 / 0 | 51.5 | 11.6 | 1 / 9 | 2.2 |",
        );
    });

    it("lists each run's criteria violations under the table", () => {
        const markdown = summaryMarkdown([
            result({ seed: 4, violations: ["silentLost 1 > 0 (C1: no silent loss)"] }),
        ]);

        expect(markdown).toContain("| small-n4-P3s-ours-clustered | 1 | 1 |");
        expect(markdown).toContain(
            "- `small-n4-P3s-ours-clustered` seed 4: silentLost 1 > 0 (C1: no silent loss)",
        );
    });

    it("says so when no run wrote a result", () => {
        expect(summaryMarkdown([])).toContain("No run wrote a result");
    });
});

describe("readResults", () => {
    let dir: string | undefined;

    afterEach(() => {
        if (dir) rmSync(dir, { recursive: true, force: true });
    });

    it("reads every result file of a folder in name order, and nothing of a missing one", () => {
        dir = mkdtempSync(join(tmpdir(), "crossing-sim-"));
        writeFileSync(join(dir, "b-seed2.json"), JSON.stringify(result({ seed: 2 })));
        writeFileSync(join(dir, "a-seed1.json"), JSON.stringify(result()));
        writeFileSync(join(dir, "notes.txt"), "not a result");

        expect(readResults(dir).map((read) => read.seed)).toEqual([1, 2]);
        expect(readResults(join(dir, "missing"))).toEqual([]);
    });
});

describe("the crossing simulation workflow", () => {
    const workflow = readRepoFile(WORKFLOW_PATH);
    const manifest = JSON.parse(readRepoFile("apps/bpmn-webview/package.json").text) as {
        name: string;
        scripts: Record<string, string>;
    };

    it("runs a script the webview has", () => {
        const scripts = yarnRunSteps(workflow).flatMap(
            (command) => new RegExp(`^workspace ${manifest.name} (\\S+)$`).exec(command)?.[1] ?? [],
        );

        expect(scripts).toEqual(["test:crossing"]);
        expect(Object.keys(manifest.scripts)).toContain("test:crossing");
    });

    it("summarizes the folder the simulation writes to", () => {
        const out = /VITE_PEER_SIM_OUT: (\S+)/.exec(workflow.text)?.[1];

        expect(out).toBeDefined();
        expect(workflow.text).toContain(
            `node .github/scripts/crossing-sim-summary.mjs apps/bpmn-webview/${out}`,
        );
    });
});

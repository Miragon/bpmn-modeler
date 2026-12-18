import type { SourceFile } from "@miragon/architecture-testing";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
    type CrossingFuzzResult,
    type CrossingPairsResult,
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
            labelsDisplaced: 1,
            labelsResized: 0,
            labelsUnmatched: 0,
            labelsMissing: 1,
            farLabels: 1,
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
            "| small-n4-P3s-ours-clustered | 2 | 0 | 50 | 3 (6.0 %) | 2 / 1 / 0 | 0 / 2 | 0 / 0 / 0 | 2 / 0 / 0 / 2 / 2 | 51.5 | 11.6 | 1 / 9 | 2.2 |",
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

    it("shows a dash for a run that did not judge its labels", () => {
        const counts = {
            ...result().counts,
            labelsDisplaced: undefined,
            labelsResized: undefined,
            labelsUnmatched: undefined,
            labelsMissing: undefined,
            farLabels: undefined,
        };

        expect(summaryMarkdown([result({ counts })])).toContain("| 0 / 0 / 0 | – | 52.5 |");
    });

    it("says so when no run wrote a result", () => {
        expect(summaryMarkdown([])).toContain("No run wrote a result");
    });
});

const LABELS = {
    cleanMerges: 40,
    judged: 38,
    displaced: 3,
    resized: 1,
    unmatched: 0,
    missing: 4,
    far: 2,
};

function pairs(overrides: Partial<CrossingPairsResult> = {}): CrossingPairsResult {
    return {
        kind: "pairs",
        model: "unnamed",
        edits: 12,
        labels: {
            "ourHost": LABELS,
            "ourHost+gate": { ...LABELS, cleanMerges: 36, judged: 34 },
            "lineMerge": { ...LABELS, displaced: 5 },
        },
        ...overrides,
    };
}

function fuzz(overrides: Partial<CrossingFuzzResult> = {}): CrossingFuzzResult {
    return {
        kind: "fuzz",
        seed: 2,
        cases: 1000,
        labels: { ...LABELS, cleanMerges: 610, judged: 600 },
        undocked: 0,
        importWarnings: 0,
        ...overrides,
    };
}

describe("the labels against bpmn-js", () => {
    it("adds a row per pairs model and strategy, and one per fuzz seed", () => {
        const markdown = summaryMarkdown([pairs(), fuzz()]);

        expect(markdown).toContain("### Labels against bpmn-js");
        expect(markdown).toContain("| unnamed | ourHost | 40 | 38 | 3 | 1 | 0 | 4 | 2 |");
        expect(markdown).toContain("| unnamed | ourHost+gate | 36 | 34 | 3 | 1 | 0 | 4 | 2 |");
        expect(markdown).toContain("| unnamed | lineMerge | 40 | 38 | 5 | 1 | 0 | 4 | 2 |");
        expect(markdown).toContain("| 2 | 1000 | 610 | 600 | 3 | 1 | 0 | 4 | 2 | 0 | 0 |");
    });

    it("keeps the timed table to the timed runs", () => {
        const markdown = summaryMarkdown([result(), pairs()]);

        expect(markdown).toContain("| small-n4-P3s-ours-clustered | 1 | 0 |");
        expect(markdown).not.toContain("| undefined |");
    });

    it("writes no label tables without pairs or fuzz results", () => {
        expect(summaryMarkdown([result()])).not.toContain("Labels against bpmn-js");
    });

    it("writes no timed table where only pairs ran", () => {
        const markdown = summaryMarkdown([pairs()]);

        expect(markdown).not.toContain("| Configuration |");
        expect(markdown).not.toContain("No run wrote a result");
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

        expect(readResults(dir).map((read) => ("seed" in read ? read.seed : undefined))).toEqual([
            1, 2,
        ]);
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

    it("runs the pairs and the seeded fuzz in a leg of their own, through the script", () => {
        expect(workflow.text).toMatch(/VITE_PEER_SIM_PAIR_MODELS: \$\{\{ matrix\.pairModels/);
        expect(workflow.text).toMatch(/VITE_CROSSING_FUZZ: \$\{\{ matrix\.fuzz/);
        expect(manifest.scripts["test:crossing"]).toContain("src/composition/crossingEditFuzz");
    });

    it("summarizes the folder the simulation writes to", () => {
        const out = /VITE_PEER_SIM_OUT: (\S+)/.exec(workflow.text)?.[1];

        expect(out).toBeDefined();
        expect(workflow.text).toContain(
            `node .github/scripts/crossing-sim-summary.mjs apps/bpmn-webview/${out}`,
        );
    });
});

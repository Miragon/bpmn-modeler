import type { SourceFile } from "@miragon/architecture-testing";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
    type CrossingDeleteModifyResult,
    type CrossingFuzzResult,
    type CrossingPairsResult,
    type CrossingPropertyEditsResult,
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

const spread = (p50: number, p90: number, max: number) => ({
    count: 20,
    mean: p50,
    p50,
    p90,
    min: 0,
    max,
});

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
        loopDelayMs: spread(3, 60, 300),
        peerWritesCrossed: spread(1, 2, 4),
        acceptLatency: spread(45, 250, 500),
        editsOffCanvas: 0,
        peerShownMs: spread(80, 320, 900),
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
                loopDelayMs: spread(5, 90, 200),
                peerWritesCrossed: spread(3, 3, 3),
                acceptLatency: spread(55, 200, 900),
                editsOffCanvas: 3,
                offCanvasMs: spread(300, 500, 700),
                peerShownMs: spread(100, 300, 600),
            }),
        ]);

        expect(markdown).toContain(
            "| small-n4-P3s-ours-clustered | 2 | 0 | 50 | 3 (6.0 %) | 2 / 1 / 0 | 0 / 2 | 0 / 0 / 0 | 2 / 0 / 0 / 2 / 2 | 51.5 | 11.6 | 1 / 9 | 4 / 90 / 300 | 2 / 3 / 4 | 50 / 250 | 3 (300 / 500) | 90 / 320 | 2.2 |",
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

    describe("where the simulation's loop ran late", () => {
        const late = result({
            seed: 2,
            loopDelayMs: spread(900, 2300, 4000),
            acceptLatency: "not measurable",
        });

        it("shows no accept latency of a configuration none of whose runs kept the schedule", () => {
            expect(summaryMarkdown([late])).toContain(
                "| 900 / 2300 / 4000 | 1 / 2 / 4 | not measurable |",
            );
        });

        it("shows the accept latency of the runs that did, and how many", () => {
            expect(summaryMarkdown([result(), late])).toContain("| 45 / 250 (1 of 2 runs) |");
        });
    });

    it("shows a dash for a result without the loop's figures", () => {
        const before = result({
            loopDelayMs: undefined,
            peerWritesCrossed: undefined,
            acceptLatency: undefined,
        });

        expect(summaryMarkdown([before])).toContain("| 0 / 7 | – | – | – |");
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

const PROPERTIES = {
    merges: 9,
    unreadable: 0,
    kept: 20,
    refused: 0,
    peerWins: 0,
    lost: 0,
    mixed: 0,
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
        lines: {
            dTasks: { pairs: 16, kept: 16, labelsOff: 0 },
            dOthers: { pairs: 42, kept: 25, labelsOff: 3 },
            s: { pairs: 35, refused: 35, peerWins: 35, localWins: 0, mixed: 0 },
            sFlowLabel: { pairs: 5, refused: 5, peerWins: 5, localWins: 0, mixed: 0 },
            different: {
                pairs: 1990,
                written: 1920,
                refused: 70,
                misplaced: 0,
                derived: 17,
                lost: 0,
                labelsOff: 25,
            },
        },
        properties: {
            element: { ...PROPERTIES, merges: 62, kept: 130 },
            line: PROPERTIES,
            refused: { ...PROPERTIES, merges: 80, kept: 60, refused: 70, peerWins: 40 },
        },
        elementLabelsOff: 0,
        violations: [],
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
        paths: { line: 560, element: 31, sameLines: 380, alreadyMerged: 29 },
        elementLabels: { ...LABELS, cleanMerges: 30, judged: 30, displaced: 0, missing: 0, far: 0 },
        elementLabelsOff: 0,
        properties: { element: { ...PROPERTIES, merges: 30, kept: 61 }, line: PROPERTIES },
        deleteModify: { same: { cases: 168, written: 0 }, linked: { cases: 40, written: 21 } },
        violations: [],
        ...overrides,
    };
}

function deletes(overrides: Partial<CrossingDeleteModifyResult> = {}): CrossingDeleteModifyResult {
    return {
        ...fuzz(),
        kind: "deleteModify",
        cases: 696,
        deleteModify: { same: { cases: 168, written: 0 }, linked: { cases: 528, written: 274 } },
        ...overrides,
    };
}

function propertyEdits(
    overrides: Partial<CrossingPropertyEditsResult> = {},
): CrossingPropertyEditsResult {
    return {
        ...fuzz(),
        kind: "propertyEdits",
        cases: 54,
        paths: { element: 30, sameLines: 24 },
        deleteModify: { same: { cases: 0, written: 0 }, linked: { cases: 0, written: 0 } },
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

describe("the element merge", () => {
    it("writes the D, S and different-elements lines per pairs model", () => {
        const markdown = summaryMarkdown([pairs({ model: "gateway" })]);

        expect(markdown).toContain("### Element merge");
        expect(markdown).toContain(
            "| gateway | 16/16, 0 with a label off | 25/42, 3 with a label off | 35/35 refused, 35 peer wins, 0 local, 0 mixed | 5/5 | 1920/1990 written, 0 misplaced, 17 derived, 0 lost, 25 labels off | 0 / 0 | 0 |",
        );
    });

    it("writes the element merge's writes, labels and properties per fuzz seed and for the deletes", () => {
        const markdown = summaryMarkdown([fuzz(), deletes()]);

        expect(markdown).toContain("| seed 2 | 1000 | 31 | 30 / 30 | 0 | 0 / 0 | 0/168 | 21/40 |");
        expect(markdown).toContain(
            "| delete × modify | 696 | 31 | 30 / 30 | 0 | 0 / 0 | 0/168 | 274/528 |",
        );
    });

    it("writes a row for the property edits and names their missed criteria", () => {
        const markdown = summaryMarkdown([
            propertyEdits({ violations: ["propertiesMixed 1 > 0 (no mix)"] }),
        ]);

        expect(markdown).toContain(
            "| property edits | 54 | 30 | 30 / 30 | 0 | 0 / 0 | 0/0 | 0/0 |",
        );
        expect(markdown).toContain("- property edits: propertiesMixed 1 > 0 (no mix)");
    });

    it("sums a pairs model's lost and mixed properties over its paths", () => {
        const markdown = summaryMarkdown([
            pairs({
                properties: {
                    element: { ...PROPERTIES, lost: 1 },
                    line: { ...PROPERTIES, lost: 2, mixed: 3 },
                },
            }),
        ]);

        expect(markdown).toContain("| 3 / 3 | 0 |");
    });

    it("lists each result's missed element-merge criteria", () => {
        const markdown = summaryMarkdown([
            pairs({ violations: ["propertiesLost 1 > 0 (no loss)"] }),
            fuzz({ violations: ["elementMergeLabelsOff 2 > 0 (as bpmn-js)"] }),
        ]);

        expect(markdown).toContain("### Element merge criteria missed");
        expect(markdown).toContain("- pairs `unnamed`: propertiesLost 1 > 0 (no loss)");
        expect(markdown).toContain("- fuzz seed 2: elementMergeLabelsOff 2 > 0 (as bpmn-js)");
    });

    it("writes no element-merge tables for timed runs alone", () => {
        expect(summaryMarkdown([result()])).not.toContain("### Element merge");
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

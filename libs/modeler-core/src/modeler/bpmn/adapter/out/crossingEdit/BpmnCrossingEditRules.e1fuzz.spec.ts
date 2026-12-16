import { readFileSync, writeFileSync } from "node:fs";

import { elementsMisplacedByMerge, type LineAlignment, mergeCrossingEdit } from "@miragon/bpmn-modeler-shared";
import { describe, expect, it } from "vitest";

import { ModdleBpmnTextParser } from "../moddle/ModdleBpmnTextParser";
import { BpmnCrossingEditRules } from "./BpmnCrossingEditRules";

/**
 * Spike #3037 E1: our line merge (Myers and anchored) and the core's gate
 * (reading Myers and anchored) over the twin fuzz's cases, which
 * `spike-3037/e1/twin-fuzz-gen.py` writes. One JSON line per case and merge
 * alignment goes to E1_FUZZ_OUT; `spike-3037/e1/twin-fuzz-eval.py` judges
 * them. Skipped unless E1_FUZZ_CASES names the cases file.
 */

interface FuzzCase {
    readonly seed: number;
    readonly base: string;
    readonly theirs: string;
    readonly ours: string;
}

const CASES = process.env.E1_FUZZ_CASES;

describe.skipIf(!CASES)("spike #3037 E1: the twin fuzz through our merge and gate", () => {
    it("merges each case with each alignment", { timeout: 1_200_000 }, async () => {
        const { cases } = JSON.parse(readFileSync(CASES!, "utf8")) as { cases: FuzzCase[] };
        const parser = new ModdleBpmnTextParser();
        const gates = {
            myers: new BpmnCrossingEditRules(parser, { gate: "myers" }),
            anchored: new BpmnCrossingEditRules(parser, { gate: "anchored" }),
        };
        const lines: string[] = [];
        for (const { seed, base, theirs, ours } of cases) {
            const sides = { base, ours, theirs };
            for (const alignment of ["myers", "anchored"] as const satisfies LineAlignment[]) {
                const merge = mergeCrossingEdit(sides, { alignment });
                const row: Record<string, unknown> = { seed, alignment, kind: merge.kind };
                if (merge.kind === "merged") {
                    Object.assign(row, {
                        text: merge.text,
                        gateMyers: await gates.myers.admitMerged(merge.text, sides),
                        gateAnchored: await gates.anchored.admitMerged(merge.text, sides),
                        misplacedMyers: elementsMisplacedByMerge(merge.text, sides, "myers"),
                        misplacedAnchored: elementsMisplacedByMerge(merge.text, sides, "anchored"),
                    });
                }
                lines.push(JSON.stringify(row));
            }
        }
        writeFileSync(process.env.E1_FUZZ_OUT!, `${lines.join("\n")}\n`);
        expect(lines.length).toBe(cases.length * 2);
    });
});

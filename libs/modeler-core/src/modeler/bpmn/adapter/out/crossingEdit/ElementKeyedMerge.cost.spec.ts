import { describe, expect, it } from "vitest";

import {
    generateLargeC7Model,
    largeModelPresets,
} from "../../../../../../../../scripts/perf/largeBpmnModel.mjs";
import { EditorDocumentSync } from "../../../../../editorSession/service/EditorDocumentSync";
import { createTestHost } from "../../../../../testing";
import { ModdleBpmnTextParser } from "../moddle/ModdleBpmnTextParser";
import { BpmnCrossingEditRules } from "./BpmnCrossingEditRules";

/**
 * Spike #3037 E2, Way 4 "scoped": how long the core takes to merge a page sync,
 * gate and write included, with the element-keyed merge behind the line merge,
 * on the generated 500- and 2000-node models, interleaved with E3c's merge
 * (`deriveRoutes` alone) so drift hits both alike. Cases: renames of two
 * elements (the line merge merges), a rename against an attribute of one task
 * (the line merge refuses, the element merge merges), and two renames of one
 * task (both refuse; the element merge runs and refuses). Skipped unless
 * MERGE_COST=1; logs one `WAY4_COST {json}` line per model. From the
 * repository root:
 *
 *   MERGE_COST=1 corepack yarn vitest run --project modeler-core --silent=false \
 *     libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/ElementKeyedMerge.cost.spec.ts
 */

const RUNS = Number(process.env.MERGE_COST_RUNS ?? 21);

function renamedLine(text: string, lineIndex: number, suffix: string): string {
    const lines = text.split("\n");
    lines[lineIndex] = lines[lineIndex].replace(/name="([^"]*)"/, `name="$1 ${suffix}"`);
    return lines.join("\n");
}

function attributeLine(text: string, lineIndex: number): string {
    const lines = text.split("\n");
    lines[lineIndex] = lines[lineIndex].replace(/(<bpmn:\w+ id="[^"]+")/, '$1 camunda:jobPriority="9"');
    return lines.join("\n");
}

async function mergeMs(
    rules: BpmnCrossingEditRules,
    base: string,
    theirs: string,
    ours: string,
    outcomes: string[],
): Promise<number> {
    const host = createTestHost();
    const sync = new EditorDocumentSync(host.store, host.documents, rules);
    const editor = host.openEditor("/work/large.bpmn", base);
    sync.register(editor.id);
    sync.read(editor.id, false);
    editor.content = theirs;
    sync.read(editor.id, true);

    const startedAt = performance.now();
    const outcome = await sync.sync(editor.id, ours, 0, base);
    const elapsed = performance.now() - startedAt;
    outcomes.push(typeof outcome === "string" ? outcome : outcome.refusedMerge);
    return elapsed;
}

const sorted = (values: readonly number[]) => [...values].sort((a, b) => a - b);
const quantile = (values: readonly number[], q: number) =>
    sorted(values)[Math.min(values.length - 1, Math.ceil(q * values.length) - 1)];

describe.skipIf(process.env.MERGE_COST !== "1")("the cost of the scoped element merge", () => {
    it.each([500, 2000] as const)("on the %s-node model", { timeout: 600_000 }, async (nodes) => {
        const { xml } = generateLargeC7Model(largeModelPresets[nodes]);
        const namedLines = xml
            .split("\n")
            .flatMap((line, index) => (/<bpmn:\w+ id="[^"]+" name="/.test(line) ? [index] : []));
        const [early, late] = [namedLines[10], namedLines[namedLines.length - 10]];
        const cases = {
            clean: [renamedLine(xml, early, "peer"), renamedLine(xml, late, "ours")],
            scoped: [attributeLine(xml, late), renamedLine(xml, late, "ours")],
            refused: [renamedLine(xml, late, "peer"), renamedLine(xml, late, "ours")],
        } as const;
        const rules = {
            e3c: new BpmnCrossingEditRules(new ModdleBpmnTextParser(), { deriveRoutes: true }),
            way4: new BpmnCrossingEditRules(new ModdleBpmnTextParser(), {
                deriveRoutes: true,
                elementKeyed: true,
            }),
        };
        const runs: Record<string, number[]> = {};
        const outcomes: Record<string, string[]> = {};
        for (const [name, [theirs, ours]] of Object.entries(cases)) {
            for (const [variant, rule] of Object.entries(rules)) {
                await mergeMs(rule, xml, theirs, ours, []);
                runs[`${name}/${variant}`] = [];
                outcomes[`${name}/${variant}`] = [];
            }
        }
        for (let run = 0; run < RUNS; run++) {
            for (const [name, [theirs, ours]] of Object.entries(cases)) {
                for (const [variant, rule] of Object.entries(rules)) {
                    const key = `${name}/${variant}`;
                    runs[key].push(await mergeMs(rule, xml, theirs, ours, outcomes[key]));
                }
            }
        }
        expect(new Set(outcomes["scoped/way4"])).toEqual(new Set(["merged"]));
        console.log(
            `WAY4_COST ${JSON.stringify({
                nodes,
                characters: xml.length,
                runs: RUNS,
                ...Object.fromEntries(
                    Object.entries(runs).map(([key, values]) => [
                        key,
                        {
                            median: Math.round(quantile(values, 0.5)),
                            p95: Math.round(quantile(values, 0.95)),
                            max: Math.round(Math.max(...values)),
                            outcome: [...new Set(outcomes[key])].join(","),
                        },
                    ]),
                ),
            })}`,
        );
    });
});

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
 * How long the core takes to merge a page sync that crossed a peer's rename
 * of another element, gate and write included, on the generated 500- and
 * 2000-node models. Skipped unless MERGE_COST=1; each run logs one
 * `MERGE_COST {json}` line. From the repository root:
 *
 *   MERGE_COST=1 corepack yarn vitest run --project modeler-core --silent=false \
 *     libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/BpmnCrossingEditRules.cost.spec.ts
 */

const WARM_RUNS = 9;
// In every side, so the merged text warns and the gate parses both sides too.
const DANGLING_FLOW =
    '    <bpmn:sequenceFlow id="Flow_Dangling" sourceRef="Gone" targetRef="Gone" />';

function renamedLine(text: string, lineIndex: number, suffix: string): string {
    const lines = text.split("\n");
    lines[lineIndex] = lines[lineIndex].replace(/name="([^"]*)"/, `name="$1 ${suffix}"`);
    return lines.join("\n");
}

async function mergeMs(
    rules: BpmnCrossingEditRules,
    base: string,
    [theirsLine, oursLine]: readonly [number, number],
): Promise<number> {
    const host = createTestHost();
    const sync = new EditorDocumentSync(host.store, host.documents, rules);
    const editor = host.openEditor("/work/large.bpmn", base);
    sync.register(editor.id);
    sync.read(editor.id, false);
    editor.content = renamedLine(base, theirsLine, "peer");
    sync.read(editor.id, true);
    const ours = renamedLine(base, oursLine, "ours");

    const startedAt = performance.now();
    const outcome = await sync.sync(editor.id, ours, 0);
    const elapsed = performance.now() - startedAt;

    expect(outcome).toBe("merged");
    return elapsed;
}

const median = (values: readonly number[]) =>
    [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

describe.skipIf(process.env.MERGE_COST !== "1")("the cost of merging a crossing page sync", () => {
    it.each([500, 2000] as const)("on the %s-node model", { timeout: 300_000 }, async (nodes) => {
        const { xml } = generateLargeC7Model(largeModelPresets[nodes]);
        const namedLines = xml
            .split("\n")
            .flatMap((line, index) => (/<bpmn:\w+ id="[^"]+" name="/.test(line) ? [index] : []));
        const lines = [namedLines[10], namedLines[namedLines.length - 10]] as const;
        const withWarning = xml.replace(/(<bpmn:process [^>]*>\n)/, `$1${DANGLING_FLOW}\n`);
        const rules = new BpmnCrossingEditRules(new ModdleBpmnTextParser());

        const firstMs = await mergeMs(rules, xml, lines);
        const cleanMs: number[] = [];
        for (let run = 0; run < WARM_RUNS; run++) cleanMs.push(await mergeMs(rules, xml, lines));
        const warningMs: number[] = [];
        for (let run = 0; run < WARM_RUNS; run++) {
            warningMs.push(await mergeMs(rules, withWarning, [lines[0] + 1, lines[1] + 1]));
        }

        console.log(
            `MERGE_COST ${JSON.stringify({
                nodes,
                characters: xml.length,
                firstMs: Math.round(firstMs),
                cleanMedianMs: Math.round(median(cleanMs)),
                cleanMaxMs: Math.round(Math.max(...cleanMs)),
                warningMedianMs: Math.round(median(warningMs)),
                warningMaxMs: Math.round(Math.max(...warningMs)),
            })}`,
        );
    });
});

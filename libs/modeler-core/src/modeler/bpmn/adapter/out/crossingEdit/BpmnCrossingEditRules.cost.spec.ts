import { elementsMisplacedByMerge, mergeCrossingEdit } from "@miragon/bpmn-modeler-shared";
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
 * 2000-node models; and one that bent a flow whose source the peer moved, so
 * the gate finds a route both sides changed and reads the moved ends. Skipped unless MERGE_COST=1; each run logs one
 * `MERGE_COST {json}` line. From the repository root:
 *
 *   MERGE_COST=1 corepack yarn vitest run --project modeler-core --silent=false \
 *     libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/BpmnCrossingEditRules.cost.spec.ts
 *
 * Spike #3037 E1: MERGE_COST_VARIANTS=myers,anchoredMerge,anchoredMergeAndGate
 * measures each alignment of the merge and the gate, run by run in turn.
 */

const VARIANTS = {
    myers: { merge: "myers", gate: "myers" },
    anchoredMerge: { merge: "anchored", gate: "myers" },
    anchoredMergeAndGate: { merge: "anchored", gate: "anchored" },
} as const;

const variantNames = (process.env.MERGE_COST_VARIANTS ?? "myers").split(
    ",",
) as (keyof typeof VARIANTS)[];

const WARM_RUNS = 9;
// In every side, so the merged text warns and the gate parses both sides too.
const DANGLING_FLOW =
    '    <bpmn:sequenceFlow id="Flow_Dangling" sourceRef="Gone" targetRef="Gone" />';

function renamedLine(text: string, lineIndex: number, suffix: string): string {
    const lines = text.split("\n");
    lines[lineIndex] = lines[lineIndex].replace(/name="([^"]*)"/, `name="$1 ${suffix}"`);
    return lines.join("\n");
}

/** The model with `f_0_1`, from `svc_0_1` to `user_0_2`, bent twice on lines of its own. */
const withBentFlow = (xml: string) =>
    xml.replace(
        /<bpmndi:BPMNEdge id="f_0_1_di" bpmnElement="f_0_1">.*<\/bpmndi:BPMNEdge>/,
        [
            '<bpmndi:BPMNEdge id="f_0_1_di" bpmnElement="f_0_1">',
            '        <di:waypoint x="360" y="120" />',
            '        <di:waypoint x="390" y="120" />',
            '        <di:waypoint x="390" y="120" />',
            '        <di:waypoint x="420" y="120" />',
            "      </bpmndi:BPMNEdge>",
        ].join("\n"),
    );

const movedSource = (base: string) =>
    base
        .replace(
            '<bpmndi:BPMNShape id="svc_0_1_di" bpmnElement="svc_0_1"><dc:Bounds x="260" y="80"',
            '<bpmndi:BPMNShape id="svc_0_1_di" bpmnElement="svc_0_1"><dc:Bounds x="260" y="90"',
        )
        .replace('<di:waypoint x="360" y="120" />', '<di:waypoint x="360" y="130" />');

const movedBend = (base: string) =>
    base.replace(
        '<di:waypoint x="390" y="120" />\n        <di:waypoint x="420"',
        '<di:waypoint x="390" y="140" />\n        <di:waypoint x="420"',
    );

async function mergeMs(
    rules: BpmnCrossingEditRules,
    base: string,
    theirs: string,
    ours: string,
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
        const parser = new ModdleBpmnTextParser();
        const rulesOf = Object.fromEntries(
            variantNames.map((name) => [name, new BpmnCrossingEditRules(parser, VARIANTS[name])]),
        );

        const renames = (base: string, [theirsLine, oursLine]: readonly [number, number]) =>
            [renamedLine(base, theirsLine, "peer"), renamedLine(base, oursLine, "ours")] as const;
        const bent = withBentFlow(xml);
        expect(bent).not.toBe(xml);

        const firstMs: Record<string, number> = {};
        for (const name of variantNames) {
            firstMs[name] = await mergeMs(rulesOf[name], xml, ...renames(xml, lines));
        }
        const timesOf = () => Object.fromEntries(variantNames.map((name) => [name, [] as number[]]));
        const cleanMs = timesOf();
        const warningMs = timesOf();
        const routeMs = timesOf();
        const shifted = [lines[0] + 1, lines[1] + 1] as const;
        for (let run = 0; run < WARM_RUNS; run++) {
            for (const name of variantNames) {
                cleanMs[name].push(await mergeMs(rulesOf[name], xml, ...renames(xml, lines)));
            }
        }
        for (let run = 0; run < WARM_RUNS; run++) {
            for (const name of variantNames) {
                warningMs[name].push(
                    await mergeMs(rulesOf[name], withWarning, ...renames(withWarning, shifted)),
                );
            }
        }
        for (let run = 0; run < WARM_RUNS; run++) {
            for (const name of variantNames) {
                routeMs[name].push(await mergeMs(rulesOf[name], bent, movedSource(bent), movedBend(bent)));
            }
        }

        // The line diffs alone: the merge's two and the element rule's three, without parse and write.
        const diffMs = timesOf();
        const [theirsText, oursText] = renames(xml, lines);
        const sides = { base: xml, ours: oursText, theirs: theirsText };
        for (let run = 0; run < WARM_RUNS; run++) {
            for (const name of variantNames) {
                const startedAt = performance.now();
                const merge = mergeCrossingEdit(sides, { alignment: VARIANTS[name].merge });
                if (merge.kind !== "merged") throw new Error(merge.kind);
                elementsMisplacedByMerge(merge.text, sides, VARIANTS[name].gate);
                diffMs[name].push(performance.now() - startedAt);
            }
        }

        for (const name of variantNames) {
            console.log(
                `MERGE_COST ${JSON.stringify({
                    nodes,
                    ...(process.env.MERGE_COST_VARIANTS ? { variant: name } : {}),
                    characters: xml.length,
                    firstMs: Math.round(firstMs[name]),
                    cleanMedianMs: Math.round(median(cleanMs[name])),
                    cleanMaxMs: Math.round(Math.max(...cleanMs[name])),
                    warningMedianMs: Math.round(median(warningMs[name])),
                    warningMaxMs: Math.round(Math.max(...warningMs[name])),
                    routeMedianMs: Math.round(median(routeMs[name])),
                    routeMaxMs: Math.round(Math.max(...routeMs[name])),
                    diffMedianMs: Math.round(median(diffMs[name])),
                })}`,
            );
        }
    });
});

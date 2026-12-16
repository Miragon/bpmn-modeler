import { crossingFlowRoutes } from "@miragon/bpmn-modeler-shared";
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
    outcomes?: string[],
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

    if (outcomes) outcomes.push(typeof outcome === "string" ? outcome : outcome.refusedMerge);
    else expect(outcome).toBe("merged");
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

        const renames = (base: string, [theirsLine, oursLine]: readonly [number, number]) =>
            [renamedLine(base, theirsLine, "peer"), renamedLine(base, oursLine, "ours")] as const;
        const bent = withBentFlow(xml);
        expect(bent).not.toBe(xml);

        const firstMs = await mergeMs(rules, xml, ...renames(xml, lines));
        const cleanMs: number[] = [];
        for (let run = 0; run < WARM_RUNS; run++) {
            cleanMs.push(await mergeMs(rules, xml, ...renames(xml, lines)));
        }
        const warningMs: number[] = [];
        for (let run = 0; run < WARM_RUNS; run++) {
            const shifted = [lines[0] + 1, lines[1] + 1] as const;
            warningMs.push(await mergeMs(rules, withWarning, ...renames(withWarning, shifted)));
        }
        const routeMs: number[] = [];
        for (let run = 0; run < WARM_RUNS; run++) {
            routeMs.push(await mergeMs(rules, bent, movedSource(bent), movedBend(bent)));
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
                routeMedianMs: Math.round(median(routeMs)),
                routeMaxMs: Math.round(Math.max(...routeMs)),
            })}`,
        );
    });
});

// Spike #3037 E3c: the same merges with `deriveRoutes`, interleaved with today's so drift hits both alike.
describe.skipIf(process.env.MERGE_COST !== "1")("the cost of a derived route", () => {
    it.each([500, 2000] as const)("on the %s-node model", { timeout: 300_000 }, async (nodes) => {
        const { xml } = generateLargeC7Model(largeModelPresets[nodes]);
        const namedLines = xml
            .split("\n")
            .flatMap((line, index) => (/<bpmn:\w+ id="[^"]+" name="/.test(line) ? [index] : []));
        const lines = [namedLines[10], namedLines[namedLines.length - 10]] as const;
        const today = new BpmnCrossingEditRules(new ModdleBpmnTextParser());
        const derived = new BpmnCrossingEditRules(new ModdleBpmnTextParser(), {
            deriveRoutes: true,
        });
        const renames = [
            renamedLine(xml, lines[0], "peer"),
            renamedLine(xml, lines[1], "ours"),
        ] as const;
        const bent = withBentFlow(xml);
        const runs = {
            clean: [] as number[],
            cleanDerived: [] as number[],
            route: [] as number[],
            routeDerived: [] as number[],
        };
        const outcomes = { route: [] as string[], routeDerived: [] as string[] };
        await mergeMs(derived, xml, ...renames);
        for (let run = 0; run < WARM_RUNS; run++) {
            runs.clean.push(await mergeMs(today, xml, ...renames));
            runs.cleanDerived.push(await mergeMs(derived, xml, ...renames));
            runs.route.push(
                await mergeMs(today, bent, movedSource(bent), movedBend(bent), outcomes.route),
            );
            runs.routeDerived.push(
                await mergeMs(
                    derived,
                    bent,
                    movedSource(bent),
                    movedBend(bent),
                    outcomes.routeDerived,
                ),
            );
        }
        // The derivation alone, which the merge and the gate each run once.
        const scanMs: number[] = [];
        for (let run = 0; run < WARM_RUNS; run++) {
            const startedAt = performance.now();
            crossingFlowRoutes({ base: bent, ours: movedBend(bent), theirs: movedSource(bent) });
            scanMs.push(performance.now() - startedAt);
        }
        console.log(
            `DERIVED_ROUTE_COST ${JSON.stringify({
                nodes,
                derivationMedianMs: Math.round(median(scanMs) * 10) / 10,
                ...Object.fromEntries(
                    Object.entries(runs).flatMap(([name, values]) => [
                        [`${name}MedianMs`, Math.round(median(values))],
                        [`${name}MaxMs`, Math.round(Math.max(...values))],
                    ]),
                ),
                routeOutcome: [...new Set(outcomes.route)].join(","),
                routeDerivedOutcome: [...new Set(outcomes.routeDerived)].join(","),
            })}`,
        );
    });
});

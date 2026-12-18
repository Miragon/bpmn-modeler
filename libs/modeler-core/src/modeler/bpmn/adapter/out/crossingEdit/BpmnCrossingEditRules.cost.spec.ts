import { describe, expect, it } from "vitest";

import {
    generateLargeC7Model,
    largeModelPresets,
} from "../../../../../../../../scripts/perf/largeBpmnModel.mjs";
import { CrossingEditPorts } from "../../../../../editorSession/port/CrossingEditDocumentRules";
import { EditorDocumentSync } from "../../../../../editorSession/service/EditorDocumentSync";
import { createTestHost } from "../../../../../testing";
import { ModdleBpmnTextParser } from "../moddle/ModdleBpmnTextParser";
import { BpmnCrossingEditRules } from "./BpmnCrossingEditRules";
import { BpmnJsFlowRouteLayout } from "./upstreamInternals/BpmnJsFlowRouteLayout";

/**
 * How long the core takes to merge a page sync that crossed a peer's rename
 * of another element, gate and write included, on the generated 500- and
 * 2000-node models; and one that bent a flow whose source the peer moved, so
 * the merge derives the route both sides changed (`route`), each interleaved
 * with the line merge alone (`…LineOnly`), so drift hits both alike. Skipped
 * unless MERGE_COST=1; each run logs one `MERGE_COST {json}` line. From the
 * repository root:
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
    ports: CrossingEditPorts,
    base: string,
    theirs: string,
    ours: string,
): Promise<number> {
    const host = createTestHost();
    const sync = new EditorDocumentSync(host.store, host.documents, ports);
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
        const rules = new BpmnCrossingEditRules(new ModdleBpmnTextParser());
        const lineOnly: CrossingEditPorts = { rules };
        const ports: CrossingEditPorts = { rules, routes: new BpmnJsFlowRouteLayout() };

        const renames = (base: string, [theirsLine, oursLine]: readonly [number, number]) =>
            [renamedLine(base, theirsLine, "peer"), renamedLine(base, oursLine, "ours")] as const;
        const bent = withBentFlow(xml);
        expect(bent).not.toBe(xml);

        const firstMs = await mergeMs(ports, xml, ...renames(xml, lines));
        const runs = {
            clean: [] as number[],
            cleanLineOnly: [] as number[],
            warning: [] as number[],
            route: [] as number[],
            routeLineOnly: [] as number[],
        };
        const shifted = [lines[0] + 1, lines[1] + 1] as const;
        for (let run = 0; run < WARM_RUNS; run++) {
            runs.clean.push(await mergeMs(ports, xml, ...renames(xml, lines)));
            runs.cleanLineOnly.push(await mergeMs(lineOnly, xml, ...renames(xml, lines)));
            runs.warning.push(await mergeMs(ports, withWarning, ...renames(withWarning, shifted)));
            runs.route.push(await mergeMs(ports, bent, movedSource(bent), movedBend(bent)));
            runs.routeLineOnly.push(await mergeMs(lineOnly, bent, movedSource(bent), movedBend(bent)));
        }

        console.log(
            `MERGE_COST ${JSON.stringify({
                nodes,
                characters: xml.length,
                firstMs: Math.round(firstMs),
                ...Object.fromEntries(
                    Object.entries(runs).flatMap(([name, values]) => [
                        [`${name}MedianMs`, Math.round(median(values))],
                        [`${name}MaxMs`, Math.round(Math.max(...values))],
                    ]),
                ),
            })}`,
        );
    });
});

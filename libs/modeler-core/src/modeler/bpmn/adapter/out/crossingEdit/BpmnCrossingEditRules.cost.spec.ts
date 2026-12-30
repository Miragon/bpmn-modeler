import { describe, expect, it } from "vitest";

import {
    generateLargeC7Model,
    largeModelPresets,
} from "../../../../../../../../scripts/perf/largeBpmnModel.mjs";
import { isPartialMerge, isRefusedMerge } from "../../../../../editorSession/domain/documentWrite";
import { CrossingEditPorts } from "../../../../../editorSession/port/CrossingEditDocumentRules";
import { EditorDocumentSync } from "../../../../../editorSession/service/EditorDocumentSync";
import { createTestHost, RecordingNotifier } from "../../../../../testing";
import { ModdleBpmnTextParser } from "../moddle/ModdleBpmnTextParser";
import { BpmnCrossingEditRules } from "./BpmnCrossingEditRules";
import { BpmnJsFlowRouteLayout } from "./upstreamInternals/BpmnJsFlowRouteLayout";

/**
 * How long the core takes to merge a page sync that crossed a peer's rename
 * of another element, gate and write included, on the generated 500- and
 * 2000-node models; and one that bent a flow whose source the peer moved, so
 * the merge derives the route both sides changed (`route`), each interleaved
 * with the line merge alone (`…LineOnly`), so drift hits both alike. The
 * element merge behind the line merge: a rename and an attribute of one task
 * (`scoped`), two renames of it, which it refuses (`refused`), the route case
 * with a rename and an attribute of one task (`routeScoped`), and 200 tasks
 * one side renamed and the other gave an attribute (`wide`), and the scoped
 * case in a model with a comment and a CDATA text (`sections`). An edit of
 * five tasks one of which the peer renamed too, whose rest is merged
 * (`partial`), and one of nine tasks the peer changed all, whose units are
 * tried alone up to the bound (`partialBound`). Skipped unless
 * MERGE_COST=1; MERGE_COST_RUNS sets the warm runs (9 by default),
 * MERGE_COST_NODES the models (`500,2000` by default, fifty nodes a row); each model
 * logs one `MERGE_COST {json}` line with each case's median, p95 and maximum.
 * From the repository root:
 *
 *   MERGE_COST=1 MERGE_COST_RUNS=41 corepack yarn vitest run --project modeler-core --silent=false \
 *     libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/BpmnCrossingEditRules.cost.spec.ts
 */

function warmRuns(value = "9"): number {
    const runs = Number(value);
    if (!Number.isInteger(runs) || runs < 1) {
        throw new Error(`MERGE_COST_RUNS must be a positive whole number, not "${value}"`);
    }
    return runs;
}

const WARM_RUNS = warmRuns(process.env.MERGE_COST_RUNS);
const COST_NODES = (process.env.MERGE_COST_NODES ?? "500,2000").split(",").map(Number);
// Text like tags in both, which the element merge reads as text.
const SECTIONS = [
    '    <!-- was <bpmn:task id="svc_0_1" name="Old"> -->',
    '    <bpmn:textAnnotation id="Note_Sections">',
    "      <bpmn:text><![CDATA[a < b",
    '<bpmn:task id="svc_0_1">',
    "]]></bpmn:text>",
    "    </bpmn:textAnnotation>",
].join("\n");
// In every side, so the merged text warns and the gate parses the document too.
const DANGLING_FLOW =
    '    <bpmn:sequenceFlow id="Flow_Dangling" sourceRef="Gone" targetRef="Gone" />';

function renamedLine(text: string, lineIndex: number, suffix: string): string {
    const lines = text.split("\n");
    lines[lineIndex] = lines[lineIndex].replace(/name="([^"]*)"/, `name="$1 ${suffix}"`);
    return lines.join("\n");
}

function prioritisedLine(text: string, lineIndex: number): string {
    const lines = text.split("\n");
    lines[lineIndex] = lines[lineIndex].replace(
        /(<bpmn:\w+ id="[^"]+")/,
        '$1 camunda:jobPriority="9"',
    );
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

// The route bpmn-js lays for the source's move alone, so the derivation keeps the other side's bend.
const movedSource = (base: string) =>
    base
        .replace(
            '<bpmndi:BPMNShape id="svc_0_1_di" bpmnElement="svc_0_1"><dc:Bounds x="260" y="80"',
            '<bpmndi:BPMNShape id="svc_0_1_di" bpmnElement="svc_0_1"><dc:Bounds x="260" y="90"',
        )
        .replace(
            '<di:waypoint x="360" y="120" />\n        <di:waypoint x="390" y="120" />',
            '<di:waypoint x="360" y="130" />\n        <di:waypoint x="390" y="130" />',
        );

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
    expected: "merged" | "partial" | "sameLines" | "sameProperty" = "merged",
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

    expect(
        isPartialMerge(outcome)
            ? "partial"
            : isRefusedMerge(outcome)
              ? outcome.refusedMerge
              : outcome,
    ).toBe(expected);
    return elapsed;
}

const quantile = (values: readonly number[], q: number) =>
    [...values].sort((a, b) => a - b)[
        Math.min(values.length - 1, Math.ceil(q * values.length) - 1)
    ];

describe.skipIf(process.env.MERGE_COST !== "1")("the cost of merging a crossing page sync", () => {
    it.each(COST_NODES)("on the %s-node model", { timeout: 1_800_000 }, async (nodes) => {
        const { xml } = generateLargeC7Model(
            largeModelPresets[nodes as keyof typeof largeModelPresets] ?? {
                rows: nodes / 50,
                perRow: 50,
            },
        );
        const namedLines = xml
            .split("\n")
            .flatMap((line, index) => (/<bpmn:\w+ id="[^"]+" name="/.test(line) ? [index] : []));
        const lines = [namedLines[10], namedLines[namedLines.length - 10]] as const;
        const withWarning = xml.replace(/(<bpmn:process [^>]*>\n)/, `$1${DANGLING_FLOW}\n`);
        const rules = new BpmnCrossingEditRules(new ModdleBpmnTextParser());
        const logger = new RecordingNotifier();
        const lineOnly: CrossingEditPorts = { rules, logger };
        const ports: CrossingEditPorts = { rules, routes: new BpmnJsFlowRouteLayout(), logger };

        const renames = (base: string, [theirsLine, oursLine]: readonly [number, number]) =>
            [renamedLine(base, theirsLine, "peer"), renamedLine(base, oursLine, "ours")] as const;
        const bent = withBentFlow(xml);
        expect(bent).not.toBe(xml);
        const bentLate = bent.split("\n").indexOf(xml.split("\n")[lines[1]]);
        const withSections = xml.replace(/(<bpmn:process [^>]*>\n)/, `$1${SECTIONS}\n`);
        const sectionsLine = lines[1] + SECTIONS.split("\n").length;
        const step = Math.max(1, Math.floor(namedLines.length / 200));
        const spread = namedLines.filter((_, index) => index % step === 0).slice(0, 200);
        const elementCases = {
            scoped: [
                xml,
                prioritisedLine(xml, lines[1]),
                renamedLine(xml, lines[1], "ours"),
                "merged",
            ],
            refused: [
                xml,
                renamedLine(xml, lines[1], "peer"),
                renamedLine(xml, lines[1], "ours"),
                "sameLines",
            ],
            routeScoped: [
                bent,
                prioritisedLine(movedSource(bent), bentLate),
                renamedLine(movedBend(bent), bentLate, "ours"),
                "merged",
            ],
            sections: [
                withSections,
                prioritisedLine(withSections, sectionsLine),
                renamedLine(withSections, sectionsLine, "ours"),
                "merged",
            ],
            partial: [
                xml,
                renamedLine(xml, spread[0], "peer"),
                spread.slice(0, 5).reduce((text, line) => renamedLine(text, line, "ours"), xml),
                "partial",
            ],
            partialBound: [
                xml,
                renamedLine(
                    spread.slice(1, 9).reduce((text, line) => prioritisedLine(text, line), xml),
                    spread[0],
                    "peer",
                ),
                spread.slice(0, 9).reduce((text, line) => renamedLine(text, line, "ours"), xml),
                "partial",
            ],
            wide: [
                xml,
                spread.reduce((text, line) => prioritisedLine(text, line), xml),
                spread.reduce((text, line) => renamedLine(text, line, "ours"), xml),
                "merged",
            ],
        } as const;

        const firstMs = await mergeMs(ports, xml, ...renames(xml, lines));
        const runs = {
            clean: [] as number[],
            cleanLineOnly: [] as number[],
            warning: [] as number[],
            route: [] as number[],
            routeLineOnly: [] as number[],
            scoped: [] as number[],
            refused: [] as number[],
            routeScoped: [] as number[],
            sections: [] as number[],
            partial: [] as number[],
            partialBound: [] as number[],
            wide: [] as number[],
        };
        const shifted = [lines[0] + 1, lines[1] + 1] as const;
        for (let run = 0; run < WARM_RUNS; run++) {
            runs.clean.push(await mergeMs(ports, xml, ...renames(xml, lines)));
            runs.cleanLineOnly.push(await mergeMs(lineOnly, xml, ...renames(xml, lines)));
            runs.warning.push(await mergeMs(ports, withWarning, ...renames(withWarning, shifted)));
            runs.route.push(await mergeMs(ports, bent, movedSource(bent), movedBend(bent)));
            runs.routeLineOnly.push(
                await mergeMs(lineOnly, bent, movedSource(bent), movedBend(bent), "sameProperty"),
            );
            for (const [name, [base, theirs, ours, expected]] of Object.entries(elementCases)) {
                runs[name as keyof typeof elementCases].push(
                    await mergeMs(ports, base, theirs, ours, expected),
                );
            }
        }

        console.log(
            `MERGE_COST ${JSON.stringify({
                nodes,
                characters: xml.length,
                firstMs: Math.round(firstMs),
                ...Object.fromEntries(
                    Object.entries(runs).flatMap(([name, values]) => [
                        [`${name}MedianMs`, Math.round(quantile(values, 0.5))],
                        [`${name}P95Ms`, Math.round(quantile(values, 0.95))],
                        [`${name}MaxMs`, Math.round(Math.max(...values))],
                    ]),
                ),
            })}`,
        );
    });
});

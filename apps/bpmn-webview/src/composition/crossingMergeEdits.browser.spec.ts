import { mergeCrossingEdit } from "@miragon/bpmn-modeler-shared";
import { afterEach, describe, expect, it } from "vitest";

import restaurantXml from "../../../../resources/example-process/c8/restaurant-miranum-c8.bpmn?raw";
import { bothEditsPlayed, playedXml } from "../testing/bothEditsPlayed";
import {
    applyLocalEdit,
    type Edit,
    type EditKind,
    isSkipped,
    withSeededRandom,
} from "../testing/crossingOps";
import { mulberry32, parseSeeds, pick } from "../testing/crossingSchedule";
import { type LabelsOffPlay, labelsOffPlay } from "../testing/labelBounds";
import { admitMergedBpmn } from "../testing/mergedTextGate";
import { changedFacts, elementFacts, misplacedFacts } from "../testing/modelFacts";
import { modelGraph } from "../testing/modelGraph";
import { WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

// A CI runner under load has taken more than the default 20 s to settle a larger model.
const READY_TIMEOUT_MS = 60_000;

/**
 * A property of the line merge and its gate, with real editor edits: each
 * pair edits one opened model twice through bpmn-js, a peer with one to three
 * edits and the local person with one or two, each on its own half of the
 * flow nodes, then merges the local text onto the peer's. Every merge the
 * emulated gate admits must leave each element as the side that changed it
 * made it, its parent included. A pair where both changed one element is
 * left out: the property says nothing about it. Logs one
 * `CROSSING_MERGE_RESULT {json}` line per model.
 *
 * Without the gate's element rule seed 1 finds a change moved into a twin
 * task three times; with it the gate refuses those three. The two models
 * took about 38 s on a loaded machine.
 * VITE_CROSSING_MERGE_SEEDS runs other seeds (`2,5`, `1-20`).
 * VITE_CROSSING_MERGE_LABELS=1 adds `labels`: the admitted merges whose labels
 * differ from those one bpmn-js lays that makes the local edits on the peer's
 * text, report-only. It plays the peer first, as `KINDS` holds no bend point.
 * It is off by default: the play took the run from 30 s to 47 s, and its
 * imports change the ids later pairs draw.
 */

const SEEDS = parseSeeds(String(import.meta.env.VITE_CROSSING_MERGE_SEEDS ?? "1"));
const JUDGE_LABELS = import.meta.env.VITE_CROSSING_MERGE_LABELS === "1";
// The line merge misplaces a change only where one side moves a block of
// twins, by a type change or a delete undone, and the other changes the
// twins' inner lines; those kinds are drawn twice or three times as often.
const KINDS: readonly EditKind[] = [
    "rename",
    "move",
    "documentation",
    "replace",
    "replace",
    "remove",
    "removeAndUndo",
    "removeAndUndo",
    "removeAndUndo",
    "append",
    "header",
    "header",
    "retries",
    "retries",
];

const EMPTY_C8 = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:zeebe="http://camunda.org/schema/zeebe/1.0" xmlns:modeler="http://camunda.org/schema/modeler/1.0" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn" modeler:executionPlatform="Camunda Cloud" modeler:executionPlatformVersion="8.8.0">
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:startEvent id="StartEvent_1" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="StartEvent_1_di" bpmnElement="StartEvent_1">
        <dc:Bounds x="179" y="159" width="36" height="36" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

interface Bo {
    readonly values?: Bo[];
}

interface Shape {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

interface Modeling {
    appendShape(source: Shape, shape: { type: string }, position: { x: number; y: number }): Shape;
    updateLabel(element: Shape, label: string): void;
    updateProperties(element: Shape, properties: Record<string, unknown>): void;
}

interface Modeler {
    saveXML(options: { format: boolean }): Promise<{ xml?: string }>;
    importXML(xml: string): Promise<unknown>;
}

async function exportOf(webview: WebviewUnderTest): Promise<string> {
    return (await webview.surface.get<Modeler>("bpmnjs").saveXML({ format: true })).xml ?? "";
}

async function ourSerialization(xml: string): Promise<string> {
    const webview = await WebviewUnderTest.boot(bootstrap, {
        xml,
        readyTimeoutMs: READY_TIMEOUT_MS,
    });
    try {
        return await exportOf(webview);
    } finally {
        webview.dispose();
    }
}

/** Service tasks of one job type with a header each, the lines a line merge finds twice. */
async function chainOfTwins(tasks: number): Promise<string> {
    const webview = await WebviewUnderTest.boot(bootstrap, {
        xml: EMPTY_C8,
        readyTimeoutMs: READY_TIMEOUT_MS,
    });
    try {
        const { surface } = webview;
        const modeling = surface.get<Modeling>("modeling");
        const moddle = surface.get<{
            create(type: string, properties?: Record<string, unknown>): Bo;
        }>("moddle");
        withSeededRandom(mulberry32(0), () => {
            let last = surface
                .get<{ get(id: string): Shape }>("elementRegistry")
                .get("StartEvent_1");
            const next = (type: string) =>
                modeling.appendShape(
                    last,
                    { type },
                    { x: last.x + last.width + 100, y: last.y + last.height / 2 },
                );
            for (let index = 1; index <= tasks; index++) {
                const task = next("bpmn:ServiceTask");
                modeling.updateLabel(task, `Send mail ${index}`);
                modeling.updateProperties(task, {
                    extensionElements: moddle.create("bpmn:ExtensionElements", {
                        values: [
                            moddle.create("zeebe:TaskDefinition", { type: "send-mail" }),
                            moddle.create("zeebe:TaskHeaders", {
                                values: [
                                    moddle.create("zeebe:Header", {
                                        key: "template",
                                        value: "default",
                                    }),
                                ],
                            }),
                        ],
                    }),
                });
                last = task;
            }
            modeling.updateLabel(next("bpmn:EndEvent"), "Done");
        });
        return await exportOf(webview);
    } finally {
        webview.dispose();
    }
}

interface Tally {
    pairs: number;
    overlapping: number;
    refused: Record<string, number>;
    admitted: number;
    misplaced: Array<{ pair: number; peer: string[]; local: string[]; facts: string[] }>;
    labels?: {
        off: Array<{ pair: number } & LabelsOffPlay>;
        notJudged: number;
        firstPlayError?: string;
    };
}

const EDIT_OPTIONS = { appendedJobType: "send-mail" };

/** Hands out the draws an edit took, so its replay makes the same ids. */
function replayOf(draws: readonly number[]): () => number {
    let at = 0;
    return () => draws[at++] ?? 0.5;
}

async function mergePairs(
    model: string,
    opened: string,
    seed: number,
    pairs: number,
): Promise<Tally> {
    const webview = await WebviewUnderTest.boot(bootstrap, {
        xml: opened,
        readyTimeoutMs: READY_TIMEOUT_MS,
    });
    const bpmnjs = webview.surface.get<Modeler>("bpmnjs");
    const nodes = modelGraph(opened)
        .nodes.map((node) => node.id)
        .sort();
    const halves = [nodes.filter((_, at) => at % 2 === 0), nodes.filter((_, at) => at % 2 === 1)];
    const baseFacts = elementFacts(opened);
    if (!baseFacts) throw new Error(`${model} does not parse`);

    const editSide = async (random: () => number, side: "L" | "P", count: number) => {
        await bpmnjs.importXML(opened);
        const made: string[] = [];
        const replays: Array<() => void> = [];
        for (let index = 0; index < count; index++) {
            const kind = pick(random, KINDS);
            const target = pick(random, halves[side === "L" ? 0 : 1]);
            const edit: Edit = {
                tag: `${side}${index}`,
                actor: side === "L" ? 0 : 1,
                kind,
                target,
                dy: side === "L" ? 40 : -40,
            };
            const draws: number[] = [];
            const recording = () => {
                const draw = random();
                draws.push(draw);
                return draw;
            };
            const outcome = applyLocalEdit(webview.surface, edit, recording, EDIT_OPTIONS);
            if (isSkipped(outcome)) continue;
            made.push(`${kind} ${target}`);
            replays.push(() => {
                const again = applyLocalEdit(webview.surface, edit, replayOf(draws), EDIT_OPTIONS);
                if (isSkipped(again)) throw new Error(again.skipped);
            });
        }
        return { made, replays, text: await exportOf(webview) };
    };
    const changedIds = (text: string) =>
        new Set(
            changedFacts(baseFacts, elementFacts(text) ?? new Map()).map((changed) => changed.id),
        );

    const tally: Tally = {
        pairs: 0,
        overlapping: 0,
        refused: {},
        admitted: 0,
        misplaced: [],
        ...(JUDGE_LABELS && { labels: { off: [], notJudged: 0 } }),
    };
    for (let pair = 0; pair < pairs; pair++) {
        const random = mulberry32(seed * 104_729 + pair);
        const peer = await editSide(random, "P", 1 + Math.floor(random() * 3));
        const local = await editSide(random, "L", 1 + Math.floor(random() * 2));
        if (peer.text === opened || local.text === opened) continue;
        tally.pairs++;
        const peerChanged = changedIds(peer.text);
        if ([...changedIds(local.text)].some((id) => peerChanged.has(id))) {
            tally.overlapping++;
            continue;
        }
        const sides = { base: opened, ours: local.text, theirs: peer.text };
        const merge = mergeCrossingEdit(sides);
        const verdict = merge.kind === "merged" ? admitMergedBpmn(merge.text, sides) : merge.kind;
        if (verdict !== "admitted") {
            tally.refused[verdict] = (tally.refused[verdict] ?? 0) + 1;
            continue;
        }
        tally.admitted++;
        const merged = merge.kind === "merged" ? merge.text : "";
        if (tally.labels) {
            const result = await bothEditsPlayed(bpmnjs, peer.text, local.replays);
            const played = playedXml(result);
            if (played === undefined) {
                tally.labels.notJudged++;
                tally.labels.firstPlayError ??= "error" in result ? result.error : undefined;
            } else {
                const off = labelsOffPlay(merged, played);
                if (Object.values(off).some((ids) => ids.length > 0)) {
                    tally.labels.off.push({ pair, ...off });
                }
            }
        }
        const misplaced = misplacedFacts(opened, local.text, peer.text, merged);
        if (misplaced?.length !== 0) {
            tally.misplaced.push({
                pair,
                peer: peer.made,
                local: local.made,
                facts: misplaced?.map(({ id, fact }) => `${id} ${fact}`) ?? ["unparsable"],
            });
        }
    }
    webview.dispose();
    return tally;
}

describe("a crossing merge of real editor edits on separate elements", () => {
    afterEach(() => {
        WebviewUnderTest.disposeLive();
    });

    // The twins need many pairs to meet; the example guards against refusing what is right.
    const models = [
        { name: "six service tasks of one job type", pairs: 760, open: () => chainOfTwins(6) },
        { name: "the restaurant example", pairs: 100, open: () => ourSerialization(restaurantXml) },
    ];

    describe.for(SEEDS)("seed %i", (seed) => {
        it.for(models)(
            "leaves each element as the side that changed it made it: $name",
            { timeout: 90_000 },
            async ({ name, pairs, open }) => {
                const startedAt = performance.now();
                const tally = await mergePairs(name, await open(), seed, pairs);
                const durationS = Number(((performance.now() - startedAt) / 1000).toFixed(1));
                console.log(
                    `CROSSING_MERGE_RESULT ${JSON.stringify({ model: name, seed, durationS, ...tally })}`,
                );

                expect(tally.misplaced).toEqual([]);
                expect(tally.admitted).toBeGreaterThan(pairs / 2);
            },
        );
    });
});

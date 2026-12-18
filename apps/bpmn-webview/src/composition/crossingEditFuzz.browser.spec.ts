import type { CrossingEditSides } from "@miragon/bpmn-modeler-shared";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { commands } from "vitest/browser";

import { bothEditsPlayed, playedXml, playOrder } from "../testing/bothEditsPlayed";
import { mulberry32, parseSeeds } from "../testing/crossingSchedule";
import { labelsOffPlay, newFarLabels } from "../testing/labelBounds";
import { emptyLabelTally, tallyLabels } from "../testing/labelTally";
import { DOCKING_PX } from "../testing/mergedModel";

/**
 * A seeded fuzz of crossing edits, each judged against one bpmn-js playing
 * both. One real bpmn-js makes a local and a peer edit on a model with a
 * participant, two lanes (`flowNodeRef`), events and flows with and without
 * labels, a gateway and an expanded sub-process: renames, moves, label moves,
 * attributes, documentation, bend points, appends, a task added in the
 * sub-process, and deletes. Half the cases edit one element on both sides, a
 * quarter two linked ones. Each case is merged as VS Code merges it
 * (`mergeCrossingEditDerivingRoutes`, then the emulator's gate
 * `admitMergedBpmn`); a written merge is imported and judged by every label
 * against the play (`labelsOffPlay`, ±1 px), by the labels it puts more than
 * 20 px from their owner that neither side had so, by the connections whose
 * ends the imported canvas does not dock, and by the import's warnings.
 * Report-only: it asserts only that the model opens clean, that every written
 * merge was judged against the play and that few cases were skipped, so a
 * broken play fails the run.
 *
 * Skipped unless VITE_CROSSING_FUZZ=1. From the repository root:
 *
 *   VITE_CROSSING_FUZZ=1 VITE_CROSSING_FUZZ_SEEDS=1-3 corepack yarn vitest run \
 *     --project bpmn-webview-browser --silent=false \
 *     apps/bpmn-webview/src/composition/crossingEditFuzz.browser.spec.ts
 *
 * - VITE_CROSSING_FUZZ_SEEDS: the seeds, a list or a range, `3037` by default;
 *   one run of the cases per seed. A case's number names it within its seed.
 * - VITE_CROSSING_FUZZ_CASES: the cases per seed, 1000 by default.
 * - VITE_CROSSING_FUZZ_DUMP: `1` adds the four texts to each flagged case.
 * - VITE_PEER_SIM_OUT: a folder, relative to apps/bpmn-webview, that gets each
 *   seed's result as `fuzz-seed<seed>.json`.
 *
 * Each seed logs `CROSSING_FUZZ_CASE {json}` per flagged case and one
 * `CROSSING_FUZZ_RESULT {json}`. 1000 cases took about 25 s.
 */

const FUZZ_ENABLED = import.meta.env.VITE_CROSSING_FUZZ === "1";
const SEEDS = parseSeeds(String(import.meta.env.VITE_CROSSING_FUZZ_SEEDS ?? "3037"));
const CASES = Number(import.meta.env.VITE_CROSSING_FUZZ_CASES ?? 1000);
const DUMP = import.meta.env.VITE_CROSSING_FUZZ_DUMP === "1";
const OUT_DIR: string | undefined = import.meta.env.VITE_PEER_SIM_OUT || undefined;
// A side's own edit fails only on an element its kind cannot take; more is a broken edit helper.
const MAX_SKIPPED_SHARE = 0.1;

const FUZZ_MODEL = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" xmlns:modeler="http://camunda.org/schema/modeler/1.0" id="Definitions_Fuzz" targetNamespace="http://bpmn.io/schema/bpmn" modeler:executionPlatform="Camunda Platform" modeler:executionPlatformVersion="7.24.0">
  <bpmn:collaboration id="Collaboration_Fuzz">
    <bpmn:participant id="Participant_Fuzz" name="Orders" processRef="Process_Fuzz" />
  </bpmn:collaboration>
  <bpmn:process id="Process_Fuzz" isExecutable="true">
    <bpmn:laneSet id="LaneSet_Fuzz">
      <bpmn:lane id="Lane_Top" name="Sales">
        <bpmn:flowNodeRef>Start_1</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Task_A</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Gateway_1</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Task_B</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>End_1</bpmn:flowNodeRef>
      </bpmn:lane>
      <bpmn:lane id="Lane_Bottom" name="Shipping">
        <bpmn:flowNodeRef>Sub_1</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Task_C</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>End_2</bpmn:flowNodeRef>
      </bpmn:lane>
    </bpmn:laneSet>
    <bpmn:startEvent id="Start_1" name="Order in"><bpmn:outgoing>Flow_1</bpmn:outgoing></bpmn:startEvent>
    <bpmn:task id="Task_A" name="Check order"><bpmn:incoming>Flow_1</bpmn:incoming><bpmn:outgoing>Flow_2</bpmn:outgoing></bpmn:task>
    <bpmn:exclusiveGateway id="Gateway_1" name="Valid?"><bpmn:incoming>Flow_2</bpmn:incoming><bpmn:outgoing>Flow_3</bpmn:outgoing><bpmn:outgoing>Flow_5</bpmn:outgoing></bpmn:exclusiveGateway>
    <bpmn:task id="Task_B" name="Reject order"><bpmn:incoming>Flow_3</bpmn:incoming><bpmn:outgoing>Flow_4</bpmn:outgoing></bpmn:task>
    <bpmn:endEvent id="End_1" name="Rejected"><bpmn:incoming>Flow_4</bpmn:incoming></bpmn:endEvent>
    <bpmn:subProcess id="Sub_1" name="Fulfil"><bpmn:incoming>Flow_5</bpmn:incoming><bpmn:outgoing>Flow_6</bpmn:outgoing>
      <bpmn:startEvent id="Sub_Start"><bpmn:outgoing>Flow_S1</bpmn:outgoing></bpmn:startEvent>
      <bpmn:task id="Sub_Task" name="Pack"><bpmn:incoming>Flow_S1</bpmn:incoming><bpmn:outgoing>Flow_S2</bpmn:outgoing></bpmn:task>
      <bpmn:endEvent id="Sub_End"><bpmn:incoming>Flow_S2</bpmn:incoming></bpmn:endEvent>
      <bpmn:sequenceFlow id="Flow_S1" sourceRef="Sub_Start" targetRef="Sub_Task" />
      <bpmn:sequenceFlow id="Flow_S2" sourceRef="Sub_Task" targetRef="Sub_End" />
    </bpmn:subProcess>
    <bpmn:task id="Task_C" name="Invoice"><bpmn:incoming>Flow_6</bpmn:incoming><bpmn:outgoing>Flow_7</bpmn:outgoing></bpmn:task>
    <bpmn:endEvent id="End_2" name="Done"><bpmn:incoming>Flow_7</bpmn:incoming></bpmn:endEvent>
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Start_1" targetRef="Task_A" />
    <bpmn:sequenceFlow id="Flow_2" sourceRef="Task_A" targetRef="Gateway_1" />
    <bpmn:sequenceFlow id="Flow_3" name="no" sourceRef="Gateway_1" targetRef="Task_B" />
    <bpmn:sequenceFlow id="Flow_4" sourceRef="Task_B" targetRef="End_1" />
    <bpmn:sequenceFlow id="Flow_5" name="yes" sourceRef="Gateway_1" targetRef="Sub_1" />
    <bpmn:sequenceFlow id="Flow_6" sourceRef="Sub_1" targetRef="Task_C" />
    <bpmn:sequenceFlow id="Flow_7" sourceRef="Task_C" targetRef="End_2" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_Fuzz">
    <bpmndi:BPMNPlane id="BPMNPlane_Fuzz" bpmnElement="Collaboration_Fuzz">
      <bpmndi:BPMNShape id="Participant_Fuzz_di" bpmnElement="Participant_Fuzz" isHorizontal="true"><dc:Bounds x="100" y="60" width="1160" height="520" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Lane_Top_di" bpmnElement="Lane_Top" isHorizontal="true"><dc:Bounds x="130" y="60" width="1130" height="250" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Lane_Bottom_di" bpmnElement="Lane_Bottom" isHorizontal="true"><dc:Bounds x="130" y="310" width="1130" height="270" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Start_1_di" bpmnElement="Start_1"><dc:Bounds x="182" y="162" width="36" height="36" /><bpmndi:BPMNLabel><dc:Bounds x="179" y="205" width="43" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_A_di" bpmnElement="Task_A"><dc:Bounds x="270" y="140" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Gateway_1_di" bpmnElement="Gateway_1" isMarkerVisible="true"><dc:Bounds x="425" y="155" width="50" height="50" /><bpmndi:BPMNLabel><dc:Bounds x="434" y="125" width="32" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_B_di" bpmnElement="Task_B"><dc:Bounds x="530" y="140" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="End_1_di" bpmnElement="End_1"><dc:Bounds x="692" y="162" width="36" height="36" /><bpmndi:BPMNLabel><dc:Bounds x="687" y="205" width="47" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Sub_1_di" bpmnElement="Sub_1" isExpanded="true"><dc:Bounds x="530" y="340" width="400" height="200" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Sub_Start_di" bpmnElement="Sub_Start"><dc:Bounds x="562" y="422" width="36" height="36" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Sub_Task_di" bpmnElement="Sub_Task"><dc:Bounds x="660" y="400" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Sub_End_di" bpmnElement="Sub_End"><dc:Bounds x="832" y="422" width="36" height="36" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_C_di" bpmnElement="Task_C"><dc:Bounds x="990" y="400" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="End_2_di" bpmnElement="End_2"><dc:Bounds x="1152" y="422" width="36" height="36" /><bpmndi:BPMNLabel><dc:Bounds x="1157" y="465" width="26" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1"><di:waypoint x="218" y="180" /><di:waypoint x="270" y="180" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_2_di" bpmnElement="Flow_2"><di:waypoint x="370" y="180" /><di:waypoint x="425" y="180" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_3_di" bpmnElement="Flow_3"><di:waypoint x="475" y="180" /><di:waypoint x="530" y="180" /><bpmndi:BPMNLabel><dc:Bounds x="496" y="162" width="13" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_4_di" bpmnElement="Flow_4"><di:waypoint x="630" y="180" /><di:waypoint x="692" y="180" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_5_di" bpmnElement="Flow_5"><di:waypoint x="450" y="205" /><di:waypoint x="450" y="440" /><di:waypoint x="530" y="440" /><bpmndi:BPMNLabel><dc:Bounds x="456" y="320" width="18" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_6_di" bpmnElement="Flow_6"><di:waypoint x="930" y="440" /><di:waypoint x="990" y="440" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_7_di" bpmnElement="Flow_7"><di:waypoint x="1090" y="440" /><di:waypoint x="1152" y="440" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_S1_di" bpmnElement="Flow_S1"><di:waypoint x="598" y="440" /><di:waypoint x="660" y="440" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_S2_di" bpmnElement="Flow_S2"><di:waypoint x="760" y="440" /><di:waypoint x="832" y="440" /></bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

interface Point {
    readonly x: number;
    readonly y: number;
}

interface FuzzElement {
    readonly id: string;
    readonly type: string;
    readonly x?: number;
    readonly y?: number;
    readonly width?: number;
    readonly height?: number;
    readonly waypoints?: Point[];
    readonly source?: FuzzElement;
    readonly target?: FuzzElement;
    readonly incoming?: FuzzElement[];
    readonly outgoing?: FuzzElement[];
    readonly label?: FuzzElement;
    readonly businessObject?: {
        readonly name?: string;
        readonly $parent?: unknown;
        $instanceOf?(type: string): boolean;
    };
}

interface FuzzModeling {
    moveElements(elements: FuzzElement[], delta: Point): void;
    moveShape(shape: FuzzElement, delta: Point): void;
    updateLabel(element: FuzzElement, text: string): void;
    updateProperties(element: FuzzElement, properties: Record<string, unknown>): void;
    updateWaypoints(connection: FuzzElement, waypoints: Point[]): void;
    appendShape(source: FuzzElement, shape: { type: string }, position: Point): FuzzElement;
    createShape(shape: { type: string }, position: Point, parent: FuzzElement): FuzzElement;
    removeElements(elements: FuzzElement[]): void;
}

interface Modeler {
    saveXML(options: { format: boolean }): Promise<{ xml?: string }>;
    importXML(xml: string): Promise<{ warnings?: unknown[] }>;
}

interface Page {
    readonly registry: ElementRegistry;
    readonly modeling: FuzzModeling;
    readonly moddle: { create(type: string, attrs?: Record<string, unknown>): unknown };
    readonly modeler: Modeler;
}

type EditKind =
    | "rename"
    | "move"
    | "labelMove"
    | "attribute"
    | "documentation"
    | "waypoint"
    | "append"
    | "addInside"
    | "delete";

/** One seeded edit; its numbers are drawn when the case is made, so a replay makes it alike. */
interface FuzzEdit {
    readonly kind: EditKind;
    readonly elementId: string;
    readonly delta: Point;
    readonly segment: number;
}

interface SideEdit extends FuzzEdit {
    readonly tag: "L" | "P";
}

async function loadFuzz() {
    const [crossingEdit, flowRouteLayout, gate, crossingOps, webviewUnderTest, composition] =
        await Promise.all([
            import("@miragon/bpmn-modeler-shared/crossingEdit"),
            import("@miragon/bpmn-modeler-core/flowRouteLayout"),
            import("../testing/mergedTextGate"),
            import("../testing/crossingOps"),
            import("../testing/webviewUnderTest"),
            import("./bootstrap"),
        ]);
    const routeLayout = new flowRouteLayout.BpmnJsFlowRouteLayout();
    return {
        mergeCrossingEdit: (sides: CrossingEditSides) =>
            crossingEdit.mergeCrossingEditDerivingRoutes(sides, routeLayout),
        admitMergedBpmn: gate.admitMergedBpmn,
        withSeededRandom: crossingOps.withSeededRandom,
        WebviewUnderTest: webviewUnderTest.WebviewUnderTest,
        bootstrap: composition.bootstrap,
    };
}

let fuzz: Awaited<ReturnType<typeof loadFuzz>>;

const isA = (element: FuzzElement | undefined, type: string) =>
    element?.businessObject?.$instanceOf?.(type) ?? false;

function makeEdit(page: Page, edit: SideEdit): void {
    const element = page.registry.get(edit.elementId) as unknown as FuzzElement | undefined;
    if (!element) throw new Error(`${edit.elementId} is not on the canvas`);
    const { modeling } = page;
    const { tag } = edit;
    switch (edit.kind) {
        case "rename":
            modeling.updateLabel(element, `${element.businessObject?.name ?? ""} [${tag}]`.trim());
            return;
        case "move":
            modeling.moveElements([element], edit.delta);
            return;
        case "labelMove":
            if (!element.label) throw new Error(`${element.id} has no external label`);
            modeling.moveShape(element.label, edit.delta);
            return;
        case "attribute":
            modeling.updateProperties(element, { "camunda:jobPriority": `[${tag}]` });
            return;
        case "documentation":
            modeling.updateProperties(element, {
                documentation: [page.moddle.create("bpmn:Documentation", { text: `[${tag}]` })],
            });
            return;
        case "waypoint": {
            const points = [...(element.waypoints ?? [])];
            const segment = Math.min(edit.segment, points.length - 2);
            const [a, b] = [points[segment], points[segment + 1]];
            const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
            points.splice(segment + 1, 0, {
                x: Math.round((a.x + b.x) / 2) + (horizontal ? 0 : edit.delta.y),
                y: Math.round((a.y + b.y) / 2) + (horizontal ? edit.delta.y : 0),
            });
            modeling.updateWaypoints(element, points);
            return;
        }
        case "append": {
            const appended = modeling.appendShape(
                element,
                { type: "bpmn:Task" },
                {
                    x: (element.x ?? 0) + (element.width ?? 0) / 2 + edit.delta.x,
                    y: (element.y ?? 0) + (element.height ?? 0) / 2 + edit.delta.y,
                },
            );
            modeling.updateLabel(appended, `[${tag}]`);
            return;
        }
        case "addInside": {
            const created = modeling.createShape(
                { type: "bpmn:Task" },
                {
                    x: (element.x ?? 0) + 60 + Math.abs(edit.delta.x) * 2,
                    y: (element.y ?? 0) + 60 + Math.abs(edit.delta.y) / 2,
                },
                element,
            );
            modeling.updateLabel(created, `[${tag}]`);
            return;
        }
        case "delete":
            modeling.removeElements([element]);
    }
}

function describeEdit(edit: FuzzEdit): string {
    const numbers =
        edit.kind === "move" || edit.kind === "labelMove" || edit.kind === "append"
            ? ` ${edit.delta.x},${edit.delta.y}`
            : edit.kind === "waypoint"
              ? ` ${edit.segment}${edit.delta.y >= 0 ? "+" : ""}${edit.delta.y}`
              : "";
    return `${edit.kind} ${edit.elementId}${numbers}`;
}

/** The connections of the imported canvas whose first or last waypoint misses its end's bounds. */
function undockedConnections(page: Page): string[] {
    const docks = (point: Point, shape: FuzzElement) =>
        point.x >= (shape.x ?? 0) - DOCKING_PX &&
        point.x <= (shape.x ?? 0) + (shape.width ?? 0) + DOCKING_PX &&
        point.y >= (shape.y ?? 0) - DOCKING_PX &&
        point.y <= (shape.y ?? 0) + (shape.height ?? 0) + DOCKING_PX;
    return (page.registry.getAll() as unknown as FuzzElement[])
        .filter(({ waypoints, source, target }) => {
            if (!waypoints || !source || !target) return false;
            return !docks(waypoints[0], source) || !docks(waypoints[waypoints.length - 1], target);
        })
        .map((connection) => connection.id);
}

/** The model's elements a case can edit, the kinds each takes, and what each is linked to. */
function editablesOf(page: Page) {
    const elements = (page.registry.getAll() as unknown as FuzzElement[]).filter(
        (element) => element.type !== "label",
    );
    const editable = elements.filter(
        (element) =>
            isA(element, "bpmn:FlowNode") ||
            isA(element, "bpmn:SequenceFlow") ||
            isA(element, "bpmn:Lane"),
    );
    const kindsOf = (element: FuzzElement): EditKind[] => {
        if (isA(element, "bpmn:Lane")) return ["rename"];
        if (isA(element, "bpmn:SequenceFlow")) {
            return ["rename", "waypoint", "documentation", "delete"];
        }
        const kinds: EditKind[] = ["rename", "move", "attribute", "documentation", "delete"];
        if (element.label) kinds.push("labelMove");
        if ((element.outgoing?.length ?? 0) > 0 || isA(element, "bpmn:Task")) kinds.push("append");
        // Drawn twice as often: the sub-process is the one container a case can add to.
        if (isA(element, "bpmn:SubProcess")) kinds.push("addInside", "addInside");
        return kinds;
    };
    const linked = (element: FuzzElement): FuzzElement[] =>
        element.waypoints
            ? [element.source, element.target].filter(
                  (end): end is FuzzElement => end !== undefined,
              )
            : [...(element.incoming ?? []), ...(element.outgoing ?? [])].flatMap((flow) => {
                  const other = flow.source === element ? flow.target : flow.source;
                  return other ? [flow, other] : [flow];
              });
    return { editable, kindsOf, linked };
}

/** Draws one case: half on one element, a quarter on two linked ones, a quarter on any two; `relation` is what was drawn. */
function caseDrawer(page: Page, random: () => number) {
    const { editable, kindsOf, linked } = editablesOf(page);
    const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
    const between = (low: number, high: number) => Math.round(low + random() * (high - low));
    const editOf = (element: FuzzElement): FuzzEdit => {
        const kind = pick(kindsOf(element));
        const step = (low: number, high: number) => pick([-1, 1]) * between(low, high);
        const delta =
            kind === "labelMove"
                ? { x: step(5, 30), y: step(5, 30) }
                : kind === "move"
                  ? pick([
                        { x: 0, y: step(20, 120) },
                        { x: step(20, 120), y: 0 },
                        { x: step(20, 120), y: step(20, 120) },
                    ])
                  : kind === "append"
                    ? { x: between(120, 200), y: step(0, 120) }
                    : { x: step(10, 60), y: step(15, 60) };
        return { kind, elementId: element.id, delta, segment: between(0, 3) };
    };
    return () => {
        const localElement = pick(editable);
        const roll = random();
        const peerElement =
            roll < 0.5
                ? localElement
                : roll < 0.75
                  ? pick(
                        linked(localElement)
                            .filter((element) => editable.includes(element))
                            .concat(localElement),
                    )
                  : pick(editable);
        const relation =
            peerElement === localElement
                ? "same"
                : linked(localElement).includes(peerElement)
                  ? "linked"
                  : "apart";
        return { relation, local: editOf(localElement), peer: editOf(peerElement) };
    };
}

interface FlaggedCase {
    readonly index: number;
    readonly relation: string;
    readonly local: string;
    readonly peer: string;
    readonly displaced: string[];
    readonly resized: string[];
    readonly unmatched: string[];
    readonly missing: string[];
    readonly far: string[];
    readonly undocked: string[];
    readonly warnings: number;
    readonly texts?: Record<string, string | undefined>;
}

async function runSeed(page: Page, base: string, seed: number) {
    const drawCase = caseDrawer(page, mulberry32(seed));
    const played = (edits: readonly SideEdit[], index: number) =>
        bothEditsPlayed(
            page.modeler,
            base,
            edits.map(
                (edit) => () =>
                    fuzz.withSeededRandom(
                        mulberry32(seed * 7919 + index * 2 + (edit.tag === "L" ? 0 : 1)),
                        () => makeEdit(page, edit),
                    ),
            ),
        );
    const labels = emptyLabelTally();
    const outcomes: Record<string, number> = {};
    const flagged: FlaggedCase[] = [];
    let firstPlayError: string | undefined;
    const xmlOf = (result: Awaited<ReturnType<typeof played>>) => {
        if ("error" in result) firstPlayError ??= result.error;
        return playedXml(result);
    };
    let skipped = 0;
    let undocked = 0;
    let importWarnings = 0;
    for (let index = 0; index < CASES; index++) {
        const drawn = drawCase();
        const local: SideEdit = { ...drawn.local, tag: "L" };
        const peer: SideEdit = { ...drawn.peer, tag: "P" };
        const theirs = xmlOf(await played([peer], index));
        const ours = xmlOf(await played([local], index));
        if (theirs === undefined || ours === undefined) {
            skipped++;
            continue;
        }
        const oracle = xmlOf(await played(playOrder(local, peer), index));
        const sides: CrossingEditSides = { base, ours, theirs };
        const merge = fuzz.mergeCrossingEdit(sides);
        const verdict = merge.kind === "merged" ? fuzz.admitMergedBpmn(merge, sides) : merge.kind;
        outcomes[verdict] = (outcomes[verdict] ?? 0) + 1;
        if (merge.kind !== "merged" || verdict !== "admitted") continue;
        let warnings: number;
        try {
            warnings = (await page.modeler.importXML(merge.text)).warnings?.length ?? 0;
        } catch {
            warnings = -1;
        }
        const notDocked = warnings < 0 ? [] : undockedConnections(page);
        const off = oracle === undefined ? undefined : labelsOffPlay(merge.text, oracle);
        const far = newFarLabels(sides, merge.text);
        tallyLabels(labels, off, far);
        if (notDocked.length > 0) undocked++;
        if (warnings !== 0) importWarnings++;
        const offIds = [
            ...(off?.displaced ?? []),
            ...(off?.resized ?? []),
            ...(off?.unmatched ?? []),
            ...(off?.missing ?? []),
        ];
        if (offIds.length === 0 && far.length === 0 && notDocked.length === 0 && warnings === 0) {
            continue;
        }
        const entry: FlaggedCase = {
            index,
            relation: drawn.relation,
            local: describeEdit(local),
            peer: describeEdit(peer),
            displaced: off?.displaced ?? [],
            resized: off?.resized ?? [],
            unmatched: off?.unmatched ?? [],
            missing: off?.missing ?? [],
            far,
            undocked: notDocked,
            warnings,
            ...(DUMP && { texts: { base, ours, theirs, merged: merge.text, oracle } }),
        };
        flagged.push(entry);
        console.log(`CROSSING_FUZZ_CASE ${JSON.stringify({ seed, ...entry })}`);
    }
    return {
        kind: "fuzz",
        seed,
        cases: CASES,
        skipped,
        firstPlayError,
        outcomes,
        labels,
        undocked,
        importWarnings,
        flagged,
    };
}

describe.skipIf(!FUZZ_ENABLED)(
    "seeded crossing edits judged against one bpmn-js playing both",
    () => {
        beforeAll(async () => {
            fuzz = await loadFuzz();
        });

        afterEach(() => {
            fuzz.WebviewUnderTest.disposeLive();
        });

        it.for(SEEDS)(
            "merges or refuses each case of seed %i",
            { timeout: 3_600_000 },
            async (seed) => {
                const startedAt = performance.now();
                const webview = await fuzz.WebviewUnderTest.boot(fuzz.bootstrap, {
                    xml: FUZZ_MODEL,
                });
                try {
                    const { surface } = webview;
                    const page: Page = {
                        registry: surface.get<ElementRegistry>("elementRegistry"),
                        modeling: surface.get<FuzzModeling>("modeling"),
                        moddle: surface.get<Page["moddle"]>("moddle"),
                        modeler: surface.get<Modeler>("bpmnjs"),
                    };
                    const base = (await page.modeler.saveXML({ format: true })).xml ?? "";
                    const baseWarnings = (await page.modeler.importXML(base)).warnings?.length ?? 0;
                    const result = {
                        ...(await runSeed(page, base, seed)),
                        wallS: Math.round((performance.now() - startedAt) / 1000),
                    };
                    console.log(
                        `CROSSING_FUZZ_RESULT ${JSON.stringify({ ...result, flagged: result.flagged.length })}`,
                    );
                    if (OUT_DIR) {
                        await commands.writeFile(
                            `${OUT_DIR}/fuzz-seed${seed}.json`,
                            `${JSON.stringify(result, null, 2)}\n`,
                        );
                    }

                    expect(baseWarnings).toBe(0);
                    expect(result.labels.judged).toBe(result.labels.cleanMerges);
                    expect(result.skipped).toBeLessThan(CASES * MAX_SKIPPED_SHARE);
                } finally {
                    webview.dispose();
                }
            },
        );
    },
);

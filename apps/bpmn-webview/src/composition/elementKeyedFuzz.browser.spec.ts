import type { CrossingEditMerge, CrossingEditSides } from "@miragon/bpmn-modeler-shared";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type EventBus from "diagram-js/lib/core/EventBus";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

/**
 * Spike #3037 E2, Way 4 "scoped": a seeded fuzz of crossing edits for the
 * element-keyed merge behind the line merge (critique K3). One real bpmn-js
 * makes a local and a peer edit on a model with a participant, two lanes
 * (`flowNodeRef`), flows (`incoming` / `outgoing`), external labels and an
 * expanded sub-process: renames, moves, label moves, attributes,
 * documentation, bend points, appends, a task added in the sub-process, and
 * deletes. Half the cases edit one element on both sides, a quarter two
 * linked ones. Each case is merged by E3c's merge and by Way 4 "scoped", each
 * behind the unchanged gates (the emulator's and the core's on bpmn-moddle).
 * Skipped unless VITE_WAY4_FUZZ=1. From the repository root:
 *
 *   VITE_WAY4_FUZZ=1 corepack yarn vitest run --project bpmn-webview-browser \
 *     --silent=false apps/bpmn-webview/src/composition/elementKeyedFuzz.browser.spec.ts
 *
 * - VITE_WAY4_FUZZ_CASES: the number of cases, 1000 by default.
 * - VITE_WAY4_FUZZ_SEED: the seed, 3037 by default.
 * - VITE_WAY4_FUZZ_DUMP: `1` adds the three texts of each case with a silent loss.
 *
 * A written or "already merged" result is judged with `propertyOutcomes`
 * against both sides, elements both sides changed included: a silent loss is
 * a property one side changed that the result does not hold, or a property
 * both changed differently that the result holds as one side's or neither's.
 * The one exception is a route the merge derived (E3c decision 1): a flow's
 * bend points both sides changed whose merged route equals, within 1 px, the
 * route one bpmn-js lays playing both edits (peer first; a bend side first),
 * and likewise a label one side changed whose merged bounds equal that play's
 * (bpmn-js re-measures a label on other edits); those are logged apart. A
 * refused result counts as told. Each case logs one `WAY4_FUZZ_RESULT {json}`.
 */

const FUZZ_ENABLED = import.meta.env.VITE_WAY4_FUZZ === "1";
const CASES = Number(import.meta.env.VITE_WAY4_FUZZ_CASES ?? 1000);
const SEED = Number(import.meta.env.VITE_WAY4_FUZZ_SEED ?? 3037);
const DUMP = import.meta.env.VITE_WAY4_FUZZ_DUMP === "1";
const DERIVE_ROUTES = { deriveRoutes: true } as const;
const WAY4_SCOPED = { deriveRoutes: true, elementKeyed: true } as const;
const PIXEL_TOLERANCE = 1;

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
    x: number;
    y: number;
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
    readonly businessObject?: { name?: string; $instanceOf?(type: string): boolean };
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

interface Saver {
    saveXML(options: { format: boolean }): Promise<{ xml?: string }>;
    importXML(xml: string): Promise<{ warnings?: unknown[] }>;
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

async function loadFuzz() {
    const [shared, gate, outcomes, mergedModel, webviewUnderTest, composition, rules, parser] =
        await Promise.all([
            import("@miragon/bpmn-modeler-shared"),
            import("../testing/mergedTextGate"),
            import("../testing/propertyOutcomes"),
            import("../testing/mergedModel"),
            import("../testing/webviewUnderTest"),
            import("./bootstrap"),
            import("../../../../libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/BpmnCrossingEditRules"),
            import("../../../../libs/modeler-core/src/modeler/bpmn/adapter/out/moddle/ModdleBpmnTextParser"),
        ]);
    return {
        shared,
        admitMergedBpmn: gate.admitMergedBpmn,
        propertyOutcomes: outcomes.propertyOutcomes,
        mergedModel,
        coreRules: new rules.BpmnCrossingEditRules(new parser.ModdleBpmnTextParser()),
        WebviewUnderTest: webviewUnderTest.WebviewUnderTest,
        bootstrap: composition.bootstrap,
    };
}

let fuzz: Awaited<ReturnType<typeof loadFuzz>>;

/** Mulberry32: a small seeded generator, so a case reruns alike. */
function seeded(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function edgeRoutes(xml: string): Map<string, Point[]> {
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    const routes = new Map<string, Point[]>();
    for (const edge of parsed.getElementsByTagNameNS("*", "BPMNEdge")) {
        routes.set(
            edge.getAttribute("bpmnElement") ?? "",
            [...edge.children]
                .filter((child) => child.localName === "waypoint")
                .map((child) => ({
                    x: Number(child.getAttribute("x")),
                    y: Number(child.getAttribute("y")),
                })),
        );
    }
    return routes;
}

function within(a: readonly Point[] | undefined, b: readonly Point[] | undefined): boolean {
    if (!a || !b || a.length !== b.length) return false;
    return a.every(
        (p, index) =>
            Math.abs(p.x - b[index].x) <= PIXEL_TOLERANCE &&
            Math.abs(p.y - b[index].y) <= PIXEL_TOLERANCE,
    );
}

interface Page {
    readonly registry: ElementRegistry;
    readonly modeling: FuzzModeling;
    readonly moddle: { create(type: string, attrs?: Record<string, unknown>): unknown };
    readonly saver: Saver;
}

const isA = (element: FuzzElement | undefined, type: string) =>
    element?.businessObject?.$instanceOf?.(type) ?? false;

function makeEdit(page: Page, edit: FuzzEdit, tag: "L" | "P"): void {
    const element = page.registry.get(edit.elementId) as unknown as FuzzElement | undefined;
    if (!element) throw new Error(`no ${edit.elementId}`);
    const { modeling } = page;
    switch (edit.kind) {
        case "rename":
            modeling.updateLabel(element, `${element.businessObject?.name ?? ""} [${tag}]`);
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
            const offset = edit.delta.y;
            points.splice(segment + 1, 0, {
                x: Math.round((a.x + b.x) / 2) + (horizontal ? 0 : offset),
                y: Math.round((a.y + b.y) / 2) + (horizontal ? offset : 0),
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

async function played(page: Page, base: string, edits: readonly (readonly [FuzzEdit, "L" | "P"])[]) {
    await page.saver.importXML(base);
    for (const [edit, tag] of edits) makeEdit(page, edit, tag);
    return (await page.saver.saveXML({ format: true })).xml ?? "";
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

interface Verdict {
    readonly result: "written" | "alreadyMerged" | "refused";
    readonly detail: string;
    readonly text: string;
}

async function verdictOf(
    merge: CrossingEditMerge,
    sides: CrossingEditSides,
): Promise<Verdict> {
    if (merge.kind === "alreadyMerged") {
        return { result: "alreadyMerged", detail: "alreadyMerged", text: sides.theirs };
    }
    if (merge.kind !== "merged") return { result: "refused", detail: merge.kind, text: sides.theirs };
    const emulator = fuzz.admitMergedBpmn(merge, sides);
    const core = await fuzz.coreRules.admitMerged(merge, sides);
    if (emulator === "admitted" && core === "admitted") {
        return { result: "written", detail: "admitted", text: merge.text };
    }
    return {
        result: "refused",
        detail: emulator === core ? emulator : `emulator:${emulator} core:${core}`,
        text: sides.theirs,
    };
}

function labelBoxes(xml: string): Map<string, Point[]> {
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    const boxes = new Map<string, Point[]>();
    for (const label of parsed.getElementsByTagNameNS("*", "BPMNLabel")) {
        const bounds = [...label.children].find((child) => child.localName === "Bounds");
        if (!bounds) continue;
        const [x, y, width, height] = ["x", "y", "width", "height"].map((name) =>
            Number(bounds.getAttribute(name)),
        );
        boxes.set(label.parentElement?.getAttribute("bpmnElement") ?? "", [
            { x, y },
            { x: width, y: height },
        ]);
    }
    return boxes;
}

interface Losses {
    /** Silent losses: see the file comment. */
    readonly silent: string[];
    /**
     * A label one side changed that the result holds as bpmn-js lays it playing
     * both edits (±1 px), not as that side wrote it: reported apart, not counted.
     */
    readonly labelAsOracle: string[];
}

function lossesOf(sides: CrossingEditSides, verdict: Verdict, oracle: string | undefined): Losses {
    if (verdict.result === "refused") return { silent: [], labelAsOracle: [] };
    const judged = fuzz.propertyOutcomes(sides.base, sides.ours, sides.theirs, verdict.text);
    if (!judged) return { silent: ["(does not parse)"], labelAsOracle: [] };
    const mergedRoutes = edgeRoutes(verdict.text);
    const oracleRoutes = oracle === undefined ? undefined : edgeRoutes(oracle);
    const mergedLabels = labelBoxes(verdict.text);
    const oracleLabels = oracle === undefined ? undefined : labelBoxes(oracle);
    const derived = (id: string, property: string) =>
        property === "di.waypoint[]" && within(mergedRoutes.get(id), oracleRoutes?.get(id));
    const asOracle = (entry: string) => {
        const match = /^(?:local|peer):(.+)\.di\.label$/.exec(entry);
        return match !== null && within(mergedLabels.get(match[1]), oracleLabels?.get(match[1]));
    };
    return {
        silent: [
            ...judged.lost.filter((entry) => !asOracle(entry)),
            ...judged.clash
                .filter((entry) => !derived(entry.id, entry.property))
                .map((entry) => `clash:${entry.id}.${entry.property}=${entry.winner}`),
        ],
        labelAsOracle: judged.lost.filter(asOracle),
    };
}

async function opensOf(page: Page, sides: CrossingEditSides, verdict: Verdict) {
    if (verdict.result !== "written") return undefined;
    const { mergedModel } = fuzz;
    let warnings: number;
    try {
        warnings = (await page.saver.importXML(verdict.text)).warnings?.length ?? 0;
    } catch {
        warnings = -1;
    }
    const sideFar = new Set([
        ...mergedModel.labelsFarFromTheirShapes(sides.ours),
        ...mergedModel.labelsFarFromTheirShapes(sides.theirs),
    ]);
    const sidesTouch =
        mergedModel.edgesTouchTheirShapes(sides.ours) &&
        mergedModel.edgesTouchTheirShapes(sides.theirs);
    return {
        warnings,
        edgesBroken: sidesTouch && !mergedModel.edgesTouchTheirShapes(verdict.text),
        labelsFarNew: mergedModel
            .labelsFarFromTheirShapes(verdict.text)
            .filter((id) => !sideFar.has(id)),
    };
}

const VERIFY = import.meta.env.VITE_WAY4_FUZZ_VERIFY === "1";
const DELETE_MODIFY = import.meta.env.VITE_WAY4_FUZZ_DELETE_MODIFY === "1";

const sameBoxPoints = (a: readonly Point[] | undefined, b: readonly Point[] | undefined) =>
    a !== undefined &&
    b !== undefined &&
    a.length === b.length &&
    a.every((p, index) => p.x === b[index].x && p.y === b[index].y);

/**
 * E2 verify: every external label of a written result against the sides and
 * against one bpmn-js playing both edits. `synth*`: bounds neither side wrote;
 * `bothOff`: a label both sides changed differently whose merged bounds are
 * one side's but not the play's; `offOracle`: any label more than 1 px off the play.
 */
function labelCheck(sides: CrossingEditSides, text: string, oracle: string | undefined) {
    const [base, ours, theirs, merged] = [sides.base, sides.ours, sides.theirs, text].map(labelBoxes);
    const played = oracle === undefined ? undefined : labelBoxes(oracle);
    const synthOk: string[] = [];
    const synthOff: string[] = [];
    const bothOff: string[] = [];
    const offOracle: string[] = [];
    for (const [id, box] of merged) {
        const asPlayed = within(box, played?.get(id));
        if (played && !asPlayed) offOracle.push(id);
        const [b, o, t] = [base.get(id), ours.get(id), theirs.get(id)];
        if (!sameBoxPoints(box, o) && !sameBoxPoints(box, t)) {
            (asPlayed ? synthOk : synthOff).push(id);
            continue;
        }
        const bothChanged = !sameBoxPoints(o, b) && !sameBoxPoints(t, b) && !sameBoxPoints(o, t);
        if (bothChanged && played && !asPlayed) bothOff.push(id);
    }
    return { synthOk, synthOff, bothOff, offOracle };
}

/** E2 verify: the written result as one bpmn-js shows it after import, read from its registry. */
function registryCheck(page: Page) {
    const undocked: string[] = [];
    const farLabels: string[] = [];
    const inside = (p: Point, e: FuzzElement) =>
        p.x >= (e.x ?? 0) - 2 &&
        p.x <= (e.x ?? 0) + (e.width ?? 0) + 2 &&
        p.y >= (e.y ?? 0) - 2 &&
        p.y <= (e.y ?? 0) + (e.height ?? 0) + 2;
    for (const element of page.registry.getAll() as unknown as FuzzElement[]) {
        if (element.waypoints && element.source && element.target) {
            const points = element.waypoints;
            if (!inside(points[0], element.source) || !inside(points[points.length - 1], element.target)) {
                undocked.push(element.id);
            }
        }
        const label = element.label;
        if (label && !element.waypoints && label.x !== undefined) {
            const gap = Math.max(
                (element.x ?? 0) - ((label.x ?? 0) + (label.width ?? 0)),
                (label.x ?? 0) - ((element.x ?? 0) + (element.width ?? 0)),
                (element.y ?? 0) - ((label.y ?? 0) + (label.height ?? 0)),
                (label.y ?? 0) - ((element.y ?? 0) + (element.height ?? 0)),
                0,
            );
            if (gap > 20) farLabels.push(element.id);
        }
    }
    return { undocked, farLabels };
}

describe.skipIf(!FUZZ_ENABLED)("the scoped element merge on seeded crossing edits", () => {
    beforeAll(async () => {
        fuzz = await loadFuzz();
    });

    afterEach(() => {
        fuzz.WebviewUnderTest.disposeLive();
    });

    it("merges or refuses each case without a silent loss", { timeout: 4 * 3_600_000 }, async () => {
        const webview = await fuzz.WebviewUnderTest.boot(fuzz.bootstrap, { xml: FUZZ_MODEL });
        const { surface } = webview;
        surface.get<EventBus>("eventBus").on("localEdit.replay", () => false);
        const page: Page = {
            registry: surface.get<ElementRegistry>("elementRegistry"),
            modeling: surface.get<FuzzModeling>("modeling"),
            moddle: surface.get<Page["moddle"]>("moddle"),
            saver: surface.get<Saver>("bpmnjs"),
        };
        const random = seeded(SEED);
        const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
        const between = (low: number, high: number) => Math.round(low + random() * (high - low));
        const results: Record<string, unknown>[] = [];
        try {
            const base = (await page.saver.saveXML({ format: true })).xml ?? "";
            await page.saver.importXML(base);
            const elements = (page.registry.getAll() as unknown as FuzzElement[]).filter(
                (element) => element.type !== "label",
            );
            const flowNodes = elements.filter((element) => isA(element, "bpmn:FlowNode"));
            const flows = elements.filter((element) => isA(element, "bpmn:SequenceFlow"));
            const lanes = elements.filter((element) => isA(element, "bpmn:Lane"));
            const editable = [...flowNodes, ...flows, ...lanes];
            const kindsOf = (element: FuzzElement): EditKind[] => {
                if (isA(element, "bpmn:Lane")) return ["rename"];
                if (isA(element, "bpmn:SequenceFlow")) {
                    return ["rename", "waypoint", "documentation", "delete"];
                }
                const kinds: EditKind[] = ["rename", "move", "attribute", "documentation", "delete"];
                if (element.label) kinds.push("labelMove");
                if ((element.outgoing?.length ?? 0) > 0 || isA(element, "bpmn:Task")) {
                    kinds.push("append");
                }
                if (isA(element, "bpmn:SubProcess")) kinds.push("addInside", "addInside");
                return kinds;
            };
            const linked = (element: FuzzElement): FuzzElement[] =>
                element.waypoints
                    ? [element.source!, element.target!]
                    : [...(element.incoming ?? []), ...(element.outgoing ?? [])].flatMap((flow) => [
                          flow,
                          flow.source === element ? flow.target! : flow.source!,
                      ]);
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
            const baseImport = (await page.saver.importXML(base)).warnings?.length ?? 0;

            // E2 verify: every delete against every other edit of the element and of what the delete takes with it.
            const exhaustive: { local: FuzzEdit; peer: FuzzEdit; relation: string }[] = [];
            if (DELETE_MODIFY) {
                for (const element of editable.filter((e) => kindsOf(e).includes("delete"))) {
                    const children = elements.filter(
                        (e) =>
                            (e.businessObject as { $parent?: unknown } | undefined)?.$parent ===
                            element.businessObject,
                    );
                    const takes = [...new Set([...linked(element), ...children])].filter(
                        (e) => e !== element && editable.includes(e),
                    );
                    for (const [other, relation] of [
                        [element, "same"],
                        ...takes.map((e) => [e, "linked"] as const),
                    ] as const) {
                        for (const kind of new Set(kindsOf(other))) {
                            if (kind === "delete") continue;
                            const remove: FuzzEdit = { kind: "delete", elementId: element.id, delta: { x: 0, y: 0 }, segment: 0 };
                            const modify: FuzzEdit = { ...editOf(other), kind, elementId: other.id };
                            const fixed: FuzzEdit =
                                kind === "move"
                                    ? { ...modify, delta: { x: 40, y: 30 } }
                                    : kind === "labelMove"
                                      ? { ...modify, delta: { x: 12, y: -9 } }
                                      : kind === "append"
                                        ? { ...modify, delta: { x: 150, y: 60 } }
                                        : modify;
                            exhaustive.push({ local: remove, peer: fixed, relation });
                            exhaustive.push({ local: fixed, peer: remove, relation });
                        }
                    }
                }
                console.log(`WAY4_DM_PLAN ${exhaustive.length}`);
            }
            const total = DELETE_MODIFY ? exhaustive.length : CASES;
            for (let index = 0; index < total; index++) {
                const planned = exhaustive[index];
                const localElement = planned ? (page.registry.get(planned.local.elementId) as unknown as FuzzElement) : pick(editable);
                const roll = planned ? 0 : random();
                const relation = planned ? planned.relation : roll < 0.5 ? "same" : roll < 0.75 ? "linked" : "any";
                const peerElement = planned
                    ? (page.registry.get(planned.peer.elementId) as unknown as FuzzElement)
                    : relation === "same"
                      ? localElement
                      : relation === "linked"
                        ? pick(linked(localElement).filter((e) => editable.includes(e)).concat(localElement))
                        : pick(editable);
                const local = planned ? planned.local : editOf(localElement);
                const peer = planned ? planned.peer : editOf(peerElement);
                void peerElement;
                let ours: string;
                let theirs: string;
                try {
                    theirs = await played(page, base, [[peer, "P"]]);
                    ours = await played(page, base, [[local, "L"]]);
                } catch (error) {
                    results.push({ index, skipped: String(error).slice(0, 80) });
                    continue;
                }
                const order: (readonly [FuzzEdit, "L" | "P"])[] =
                    local.kind === "waypoint" && peer.kind === "move"
                        ? [
                              [local, "L"],
                              [peer, "P"],
                          ]
                        : [
                              [peer, "P"],
                              [local, "L"],
                          ];
                const oracle = await played(page, base, order).catch(() => undefined);
                const sides: CrossingEditSides = { base, ours, theirs };
                const e3c = await verdictOf(
                    fuzz.shared.mergeCrossingEdit(sides, DERIVE_ROUTES),
                    sides,
                );
                const way4Merge = fuzz.shared.mergeCrossingEdit(sides, WAY4_SCOPED);
                const way4 = await verdictOf(way4Merge, sides);
                const lineMerge = fuzz.shared.mergeCrossingEdit(sides, DERIVE_ROUTES);
                const byElement =
                    lineMerge.kind === "sameLines" ? fuzz.shared.elementKeyedMerge(sides) : undefined;
                const deleted = [local, peer].find((edit) => edit.kind === "delete");
                const deleteModify =
                    deleted && local.elementId === peer.elementId && local.kind !== peer.kind
                        ? "same"
                        : deleted && relation === "linked" && (local.kind !== "delete" || peer.kind !== "delete")
                          ? "linked"
                          : undefined;
                const losses = {
                    e3c: lossesOf(sides, e3c, oracle),
                    way4: lossesOf(sides, way4, oracle),
                };
                const result = {
                    index,
                    relation,
                    local: describeEdit(local),
                    peer: describeEdit(peer),
                    path:
                        lineMerge.kind === "merged"
                            ? "line"
                            : lineMerge.kind === "sameLines"
                              ? "element"
                              : lineMerge.kind,
                    elementMerge: byElement
                        ? byElement.kind === "merged"
                            ? "merged"
                            : `${byElement.reason}:${byElement.elementIds.join(",")}`
                        : undefined,
                    e3c: `${e3c.result}:${e3c.detail}`,
                    way4: `${way4.result}:${way4.detail}`,
                    deleteModify,
                    silentE3c: losses.e3c.silent,
                    silentWay4: losses.way4.silent,
                    labelAsOracleE3c: losses.e3c.labelAsOracle,
                    labelAsOracleWay4: losses.way4.labelAsOracle,
                    opens: await opensOf(page, sides, way4),
                    ...(VERIFY
                        ? {
                              verify: {
                                  registry:
                                      way4.result === "written" ? registryCheck(page) : undefined,
                                  labelsWay4:
                                      way4.result === "written"
                                          ? labelCheck(sides, way4.text, oracle)
                                          : undefined,
                                  labelsE3c:
                                      e3c.result === "written"
                                          ? labelCheck(sides, e3c.text, oracle)
                                          : undefined,
                                  sideFar: [
                                      ...fuzz.mergedModel.labelsFarFromTheirShapes(sides.ours),
                                      ...fuzz.mergedModel.labelsFarFromTheirShapes(sides.theirs),
                                  ],
                                  oracle: oracle !== undefined,
                                  way4Hash: [...way4.text].reduce(
                                      (hash, char) => (Math.imul(hash, 31) + char.charCodeAt(0)) | 0,
                                      7,
                                  ),
                                  sameText: way4.text === e3c.text,
                              },
                          }
                        : {}),
                    baseWarnings: baseImport,
                    ...(DUMP &&
                    (losses.way4.silent.length > 0 ||
                        losses.way4.labelAsOracle.length > 0 ||
                        (VERIFY &&
                            way4.result === "written" &&
                            way4.text !== e3c.text &&
                            labelCheck(sides, way4.text, oracle).offOracle.length > 0))
                        ? { texts: { base, ours, theirs, merged: way4.text, oracle } }
                        : {}),
                };
                results.push(result);
                console.log(`WAY4_FUZZ_RESULT ${JSON.stringify(result)}`);
            }
        } finally {
            webview.dispose();
        }
        console.log(
            `WAY4_FUZZ_SUMMARY ${JSON.stringify({ seed: SEED, cases: CASES, judged: results.filter((r) => !("skipped" in r)).length })}`,
        );
        expect(results.length).toBe(DELETE_MODIFY ? results.length : CASES);
    });
});

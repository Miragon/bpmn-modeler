import type { CrossingEditSides } from "@miragon/bpmn-modeler-shared";
import { commentAndCdataRanges } from "@miragon/bpmn-modeler-types/domain";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { commands } from "vitest/browser";

import { bothEditsPlayed, playedXml, playOrder } from "../testing/bothEditsPlayed";
import { type ElementMergeCounts, elementMergeViolations } from "../testing/crossingCriteria";
import { mulberry32, parseSeeds } from "../testing/crossingSchedule";
import { labelsOffPlay, newFarLabels } from "../testing/labelBounds";
import { emptyLabelTally, type LabelTally, tallyLabels } from "../testing/labelTally";
import { DOCKING_PX } from "../testing/mergedModel";
import {
    bothChangedVerdicts,
    emptyPropertyTally,
    type PropertyTally,
    tallyProperties,
} from "../testing/propertyOutcomes";

/**
 * A seeded fuzz of crossing edits, each judged against one bpmn-js playing
 * both. One real bpmn-js makes a local and a peer edit on a model with a
 * participant, two lanes (`flowNodeRef`), events and flows with and without
 * labels, a gateway, an expanded sub-process, a CDATA script and comments
 * that hold text like tags (`withSections`): renames, moves, label moves,
 * attributes, documentation, bend points, appends, a task added in the
 * sub-process, and deletes. Half the cases edit one element on both sides, a
 * quarter two linked ones. Each case is merged as VS Code merges it
 * (`mergeCrossingEditDerivingRoutes`, then the emulator's gate
 * `admitMergedBpmn`); a written merge is imported and judged by every label
 * against the play (`labelsOffPlay`, ±1 px), by the labels it puts more than
 * 20 px from their owner that neither side had so, by the connections whose
 * ends the imported canvas does not dock, and by the import's warnings.
 *
 * The run fails where the element merge, the path where the line merge
 * refused with `sameLines`, writes a label off the play or far, where a
 * property of an element both sides changed is lost or mixed without a
 * notice (`bothChangedVerdicts`), on any path, and where a delete against a
 * change of the same element is written (`crossingCriteria.ts`,
 * `elementMergeViolations`). In about half the seeded cases a side also edits
 * the sections in its text (`SECTION_EDITS`: changes a comment or the script,
 * moves a comment, splits one over a task's closing line, adds one), and the
 * run fails where a written merge holds a section no side holds, holds one more
 * often than any side, or lacks one a side alone changed (`sectionVerdict`). Line-path labels stay report-only. A second test
 * plays every delete against every other edit of the element and of each
 * element the delete removes with it, both ways. A third plays every pair of
 * property edits of one element on a model of its own: implementations,
 * decisions, callees and forms with their version bindings, a script edited
 * by line, a condition edited by line, event definitions, renames and
 * attributes, each side also setting another attribute of the start tag, so
 * the line merge clashes and the element merge decides; and each pair with a
 * script or condition edit once more without it, which the line merge decides,
 * a script also with insertions at one point, the local one starting the peer's.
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
 *   seed's result as `fuzz-seed<seed>.json` and the deletes' as
 *   `fuzz-delete-modify.json`, the property edits' as `fuzz-property-edits.json`.
 *
 * Each seed logs `CROSSING_FUZZ_CASE {json}` per flagged case and one
 * `CROSSING_FUZZ_RESULT {json}`, the deletes one `CROSSING_FUZZ_DELETE_MODIFY`,
 * the property edits one `CROSSING_FUZZ_PROPERTY_EDITS`.
 * 1000 cases took about 25 s.
 */

const FUZZ_ENABLED = import.meta.env.VITE_CROSSING_FUZZ === "1";
const SEEDS = parseSeeds(String(import.meta.env.VITE_CROSSING_FUZZ_SEEDS ?? "3037"));
const CASES = Number(import.meta.env.VITE_CROSSING_FUZZ_CASES ?? 1000);
const DUMP = import.meta.env.VITE_CROSSING_FUZZ_DUMP === "1";
const OUT_DIR: string | undefined = import.meta.env.VITE_PEER_SIM_OUT || undefined;
// A side's own edit fails only on an element its kind cannot take; more is a broken edit helper.
const MAX_SKIPPED_SHARE = 0.1;
const DELETE_MODIFY_SEED = 11;
const PROPERTY_EDITS_SEED = 13;

const escapedXml = (text: string) =>
    text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

// Text like tags in a CDATA script and in comments, as hand-written Camunda 7 models and agents leave them.
const SECTION_SCRIPT = `if (a < b) {\n  out = '<bpmn:task id="Task_A">'\n}`;
const SECTIONS: readonly (readonly [RegExp, string])[] = [
    [
        /\n( *)(<camunda:script scriptFormat="groovy">)([^<]*)(<\/camunda:script>)/,
        `\n$1$2<![CDATA[${SECTION_SCRIPT}]]>$4`,
    ],
    [
        /(<bpmn:process id="Process_Fuzz"[^>\n]*>\n)/,
        '$1    <!-- was <bpmn:task id="Task_A" name="Check">\n    </bpmn:process> -->\n',
    ],
    [
        /(<bpmn:subProcess id="Sub_1"[^>\n]*>\n)/,
        '$1      <!-- <bpmn:startEvent id="Sub_Start"> -->\n',
    ],
    [
        /(<bpmndi:BPMNPlane id="BPMNPlane_Fuzz"[^>\n]*>\n)/,
        '$1      <!-- <bpmndi:BPMNShape id="Task_A_di" bpmnElement="Task_A">\n        <dc:Bounds x="0" y="0" width="1" height="1" />\n      </bpmndi:BPMNShape> -->\n',
    ],
];

/**
 * A text bpmn-js exported, with the fuzz model's comments and CDATA script
 * written back where a peer that keeps them has them; bpmn-js drops comments
 * and escapes a CDATA section's text. A script one side changed keeps its text.
 */
function withSections(xml: string): string {
    return SECTIONS.reduce((text, [at, written]) => {
        if (at === SECTIONS[0][0]) {
            const body = at.exec(text)?.[3];
            if (body !== escapedXml(SECTION_SCRIPT)) return text;
        }
        return text.replace(at, written);
    }, xml);
}

/** A side's edit of the sections, made in its text after the export, as a peer that keeps them makes it. */
type SectionEdit = "change" | "changeScript" | "move" | "split" | "add" | "addInTask";
// The process's own close, not the one the base's comment holds.
const PROCESS_CLOSE = /\n {2}<\/bpmn:process>/;
const SECTION_EDITS: Record<SectionEdit, (xml: string, tag: string) => string> = {
    change: (xml, tag) => xml.replace("<!-- was <bpmn:task", `<!-- was ${tag} <bpmn:task`),
    changeScript: (xml, tag) => xml.replace("<![CDATA[if (a < b) {", `<![CDATA[if (a < b${tag}) {`),
    move: (xml) => {
        const line = /\n( *<!-- <bpmn:startEvent id="Sub_Start"> -->)\n/.exec(xml)?.[1];
        return line === undefined
            ? xml
            : xml.replace(`${line}\n`, "").replace(PROCESS_CLOSE, `\n${line}$&`);
    },
    // A comment that runs from a task's closing line into the process.
    split: (xml, tag) =>
        xml.replace(
            /(<bpmn:task id="Task_B"[^]*?\n( *)<\/bpmn:task>)\n/,
            `$1 <!-- split ${tag}\n$2  runs on -->\n`,
        ),
    add: (xml, tag) =>
        xml.replace(PROCESS_CLOSE, `\n    <!-- added ${tag} <bpmn:task id="Task_A"> -->$&`),
    addInTask: (xml, tag) =>
        xml.replace(
            /(<bpmn:task id="Task_C"[^>\n]*>\n)/,
            `$1      <!-- agent ${tag} </bpmn:task> -->\n`,
        ),
};
const SECTION_EDIT_SHARE = 0.3;

/** The comment and CDATA sections of a text, each whole. */
const sectionsOf = (xml: string) =>
    commentAndCdataRanges(xml).map(([start, end]) => xml.slice(start, end));

/**
 * Whether a written merge holds a section no side holds (`mixed`), or lacks
 * one a side added or changed where the other side left every section as it
 * was (`lost`).
 */
function sectionVerdict(
    sides: CrossingEditSides,
    written: string | undefined,
): "kept" | "lost" | "mixed" | undefined {
    if (written === undefined) return undefined;
    const [base, ours, theirs, merged] = [sides.base, sides.ours, sides.theirs, written].map(
        sectionsOf,
    );
    const timesIn = (side: string[], section: string) =>
        side.filter((other) => other === section).length;
    // A section neither side holds, or one held more often than by any side, as a move both made written twice.
    const mixed = merged.some(
        (section) =>
            timesIn(merged, section) >
            Math.max(...[base, ours, theirs].map((side) => timesIn(side, section))),
    );
    if (mixed) return "mixed";
    const untouched = (side: string[]) => side.join("\n") === base.join("\n");
    const changedAlone = (side: string[], other: string[]) =>
        untouched(other) ? side.filter((section) => !base.includes(section)) : [];
    const changed = [...changedAlone(ours, theirs), ...changedAlone(theirs, ours)];
    return changed.every((section) => merged.includes(section)) ? "kept" : "lost";
}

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
    <bpmn:task id="Task_C" name="Invoice"><bpmn:extensionElements><camunda:inputOutput><camunda:inputParameter name="in"><camunda:script scriptFormat="groovy">${escapedXml(SECTION_SCRIPT)}</camunda:script></camunda:inputParameter></camunda:inputOutput></bpmn:extensionElements><bpmn:incoming>Flow_6</bpmn:incoming><bpmn:outgoing>Flow_7</bpmn:outgoing></bpmn:task>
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

const SCRIPT = "def a = 1\ndef b = 2\ndef c = 3\nreturn a + b + c";
const CONDITION = "${a > 1\n&& b < 2\n&& c == 3}";
const conditionXml = CONDITION.replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

const PROPERTY_MODEL = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" xmlns:modeler="http://camunda.org/schema/modeler/1.0" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" id="Definitions_Props" targetNamespace="http://bpmn.io/schema/bpmn" modeler:executionPlatform="Camunda Platform" modeler:executionPlatformVersion="7.24.0">
  <bpmn:process id="Process_Props" isExecutable="true">
    <bpmn:startEvent id="Start_1" name="Due"><bpmn:outgoing>Flow_1</bpmn:outgoing></bpmn:startEvent>
    <bpmn:serviceTask id="Task_Impl" name="Charge"><bpmn:incoming>Flow_1</bpmn:incoming><bpmn:outgoing>Flow_2</bpmn:outgoing></bpmn:serviceTask>
    <bpmn:businessRuleTask id="Rule_1" name="Decide" camunda:decisionRef="dec"><bpmn:incoming>Flow_2</bpmn:incoming><bpmn:outgoing>Flow_3</bpmn:outgoing></bpmn:businessRuleTask>
    <bpmn:callActivity id="Call_1" name="Call" calledElement="ProcA"><bpmn:incoming>Flow_3</bpmn:incoming><bpmn:outgoing>Flow_4</bpmn:outgoing></bpmn:callActivity>
    <bpmn:userTask id="Form_1" name="Fill" camunda:formRef="formA"><bpmn:incoming>Flow_4</bpmn:incoming><bpmn:outgoing>Flow_5</bpmn:outgoing></bpmn:userTask>
    <bpmn:scriptTask id="Script_1" name="Sum" scriptFormat="groovy"><bpmn:incoming>Flow_5</bpmn:incoming><bpmn:script>${SCRIPT}</bpmn:script></bpmn:scriptTask>
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Start_1" targetRef="Task_Impl" />
    <bpmn:sequenceFlow id="Flow_2" sourceRef="Task_Impl" targetRef="Rule_1" />
    <bpmn:sequenceFlow id="Flow_3" sourceRef="Rule_1" targetRef="Call_1" />
    <bpmn:sequenceFlow id="Flow_4" sourceRef="Call_1" targetRef="Form_1" />
    <bpmn:sequenceFlow id="Flow_5" sourceRef="Form_1" targetRef="Script_1"><bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">${conditionXml}</bpmn:conditionExpression></bpmn:sequenceFlow>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_Props">
    <bpmndi:BPMNPlane id="BPMNPlane_Props" bpmnElement="Process_Props">
      <bpmndi:BPMNShape id="Start_1_di" bpmnElement="Start_1"><dc:Bounds x="152" y="102" width="36" height="36" /><bpmndi:BPMNLabel><dc:Bounds x="159" y="145" width="22" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_Impl_di" bpmnElement="Task_Impl"><dc:Bounds x="240" y="80" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Rule_1_di" bpmnElement="Rule_1"><dc:Bounds x="400" y="80" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Call_1_di" bpmnElement="Call_1"><dc:Bounds x="560" y="80" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Form_1_di" bpmnElement="Form_1"><dc:Bounds x="720" y="80" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Script_1_di" bpmnElement="Script_1"><dc:Bounds x="880" y="80" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1"><di:waypoint x="188" y="120" /><di:waypoint x="240" y="120" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_2_di" bpmnElement="Flow_2"><di:waypoint x="340" y="120" /><di:waypoint x="400" y="120" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_3_di" bpmnElement="Flow_3"><di:waypoint x="500" y="120" /><di:waypoint x="560" y="120" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_4_di" bpmnElement="Flow_4"><di:waypoint x="660" y="120" /><di:waypoint x="720" y="120" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_5_di" bpmnElement="Flow_5"><di:waypoint x="820" y="120" /><di:waypoint x="880" y="120" /></bpmndi:BPMNEdge>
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
    /** The text a side writes from what bpmn-js exported. */
    readonly written: (xml: string) => string;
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
    | "delete"
    | "implementation"
    | "binding"
    | "callee"
    | "form"
    | "script"
    | "scriptInsert"
    | "condition"
    | "eventDefinition";

/** One seeded edit; its numbers are drawn when the case is made, so a replay makes it alike. */
interface FuzzEdit {
    readonly kind: EditKind;
    readonly elementId: string;
    readonly delta: Point;
    readonly segment: number;
    /** Also sets an attribute of the start tag, one per side, so the line merge clashes on it. */
    readonly marked?: boolean;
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

// As the properties panel clears them when the type changes.
const CLEARED_IMPLEMENTATION = {
    "camunda:class": undefined,
    "camunda:expression": undefined,
    "camunda:delegateExpression": undefined,
    "camunda:resultVariable": undefined,
    "camunda:type": undefined,
    "camunda:topic": undefined,
    "camunda:decisionRef": undefined,
    "camunda:decisionRefBinding": undefined,
    "camunda:decisionRefVersion": undefined,
    "camunda:mapDecisionResult": undefined,
};
const CLEARED_CALLEE = {
    "calledElement": undefined,
    "camunda:calledElementBinding": undefined,
    "camunda:calledElementVersion": undefined,
    "camunda:caseRef": undefined,
};
const CLEARED_FORM = {
    "camunda:formKey": undefined,
    "camunda:formRef": undefined,
    "camunda:formRefBinding": undefined,
    "camunda:formRefVersion": undefined,
};

/** A property edit; the two sides choose different values, and for a type, different types. */
function propertiesOf(page: Page, element: FuzzElement, edit: SideEdit): Record<string, unknown> {
    const local = edit.tag === "L";
    switch (edit.kind) {
        case "implementation":
            return {
                ...CLEARED_IMPLEMENTATION,
                ...(local ? { "camunda:class": "org.Impl" } : { "camunda:expression": "${impl}" }),
            };
        case "binding":
            if (isA(element, "bpmn:CallActivity")) {
                return {
                    "camunda:calledElementBinding": "version",
                    "camunda:calledElementVersion": local ? "3" : "4",
                };
            }
            if (isA(element, "bpmn:UserTask")) {
                return {
                    "camunda:formRefBinding": "version",
                    "camunda:formRefVersion": local ? "5" : "6",
                };
            }
            return {
                "camunda:decisionRefBinding": "version",
                "camunda:decisionRefVersion": local ? "2" : "7",
                "camunda:mapDecisionResult": "singleEntry",
                "camunda:resultVariable": `result${edit.tag}`,
            };
        case "callee":
            return {
                ...CLEARED_CALLEE,
                ...(local ? { calledElement: "ProcB" } : { "camunda:caseRef": "CaseB" }),
            };
        case "form":
            return {
                ...CLEARED_FORM,
                ...(local
                    ? { "camunda:formKey": "embedded:app:form.html" }
                    : { "camunda:formRef": "formB" }),
            };
        case "script": {
            const lines = SCRIPT.split("\n");
            const at = local ? 1 : 2;
            lines[at] = `${lines[at]}0`;
            return { script: lines.join("\n") };
        }
        case "scriptInsert": {
            // The local insertion starts the peer's, so only the local change of the last line sets them apart.
            const lines = SCRIPT.split("\n");
            lines.splice(2, 0, ...(local ? ["def x = 9"] : ["def x = 9", "def y = 8"]));
            if (local) lines[lines.length - 1] = "return a * b * c";
            return { script: lines.join("\n") };
        }
        case "condition": {
            const lines = CONDITION.split("\n");
            const at = local ? 1 : 2;
            lines[at] = lines[at].replace(/\d\b/, (digit) => `${digit}0`);
            return {
                conditionExpression: page.moddle.create("bpmn:FormalExpression", {
                    body: lines.join("\n"),
                }),
            };
        }
        case "eventDefinition":
            return {
                eventDefinitions: [
                    page.moddle.create(
                        local ? "bpmn:MessageEventDefinition" : "bpmn:TimerEventDefinition",
                        { id: `Definition_${edit.tag}` },
                    ),
                ],
            };
        default:
            throw new Error(`${edit.kind} is no property edit`);
    }
}

function makeEdit(page: Page, edit: SideEdit): void {
    const element = page.registry.get(edit.elementId) as unknown as FuzzElement | undefined;
    if (!element) throw new Error(`${edit.elementId} is not on the canvas`);
    makeOneEdit(page, element, edit);
    if (edit.marked) {
        page.modeling.updateProperties(element, {
            [edit.tag === "L" ? "camunda:asyncBefore" : "camunda:asyncAfter"]: true,
        });
    }
}

function makeOneEdit(page: Page, element: FuzzElement, edit: SideEdit): void {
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
            return;
        default:
            modeling.updateProperties(element, propertiesOf(page, element, edit));
    }
}

function describeEdit(edit: FuzzEdit, sectionEdit?: SectionEdit): string {
    const numbers =
        edit.kind === "move" || edit.kind === "labelMove" || edit.kind === "append"
            ? ` ${edit.delta.x},${edit.delta.y}`
            : edit.kind === "waypoint"
              ? ` ${edit.segment}${edit.delta.y >= 0 ? "+" : ""}${edit.delta.y}`
              : "";
    const section = sectionEdit ? `, section ${sectionEdit}` : "";
    return `${edit.kind} ${edit.elementId}${numbers}${edit.marked ? " marked" : ""}${section}`;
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
    readonly path: string;
    readonly displaced: string[];
    readonly resized: string[];
    readonly unmatched: string[];
    readonly missing: string[];
    readonly far: string[];
    readonly undocked: string[];
    readonly warnings: number;
    /** Properties of elements both sides changed that the written text lost or mixed. */
    readonly properties: string[];
    readonly texts?: Record<string, string | undefined>;
}

interface DeleteModifyTally {
    cases: number;
    written: number;
}

/** What a run of cases counts; the nightly summary reads it from the result files. */
interface FuzzTally {
    skipped: number;
    firstPlayError?: string;
    /** The host's verdict on each case: the gate's on a merge, else the merge's refusal. */
    outcomes: Record<string, number>;
    /** The merge's path: `line`, `element` (the element merge wrote it), else its refusal. */
    paths: Record<string, number>;
    labels: LabelTally;
    /** The labels of the element merge's admitted writes. */
    elementLabels: LabelTally;
    /** Element-merge writes with a label off the play. */
    elementLabelsOff: number;
    /** Verdicts on the properties of elements both sides changed, by path; a refusal as `refused`. */
    properties: Record<string, PropertyTally>;
    deleteModify: { same: DeleteModifyTally; linked: DeleteModifyTally };
    undocked: number;
    importWarnings: number;
    /** Cases with a section edit on a side, and the written ones by `sectionVerdict`. */
    sectionEdits: { cases: number; kept: number; lost: number; mixed: number };
    flagged: FlaggedCase[];
}

function emptyFuzzTally(): FuzzTally {
    return {
        skipped: 0,
        outcomes: {},
        paths: {},
        labels: emptyLabelTally(),
        elementLabels: emptyLabelTally(),
        elementLabelsOff: 0,
        properties: {},
        deleteModify: { same: { cases: 0, written: 0 }, linked: { cases: 0, written: 0 } },
        undocked: 0,
        importWarnings: 0,
        sectionEdits: { cases: 0, kept: 0, lost: 0, mixed: 0 },
        flagged: [],
    };
}

function countsOf(tally: FuzzTally): ElementMergeCounts {
    const properties = Object.values(tally.properties);
    return {
        elementMergeLabelsOff: tally.elementLabelsOff,
        elementMergeNotJudged: tally.elementLabels.cleanMerges - tally.elementLabels.judged,
        propertiesLost: properties.reduce((sum, counts) => sum + counts.lost, 0),
        propertiesMixed: properties.reduce((sum, counts) => sum + counts.mixed, 0),
        deleteModifyWritten: tally.deleteModify.same.written,
    };
}

interface PlannedCase {
    readonly relation: string;
    readonly local: FuzzEdit;
    readonly peer: FuzzEdit;
    readonly sections?: { readonly local?: SectionEdit; readonly peer?: SectionEdit };
}

/** Plays, merges and judges one case into `tally`; `seed` and `index` seed its edits. */
async function judgeCase(
    page: Page,
    base: string,
    planned: PlannedCase,
    seed: number,
    index: number,
    tally: FuzzTally,
): Promise<void> {
    const played = (edits: readonly SideEdit[]) =>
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
    const xmlOf = (result: Awaited<ReturnType<typeof played>>) => {
        if ("error" in result) tally.firstPlayError ??= result.error;
        const xml = playedXml(result);
        return xml === undefined ? undefined : page.written(xml);
    };
    const local: SideEdit = { ...planned.local, tag: "L" };
    const peer: SideEdit = { ...planned.peer, tag: "P" };
    const withSectionEdit = (
        xml: string | undefined,
        edit: SectionEdit | undefined,
        tag: string,
    ) => (xml === undefined || edit === undefined ? xml : SECTION_EDITS[edit](xml, tag));
    const theirs = withSectionEdit(xmlOf(await played([peer])), planned.sections?.peer, "[P]");
    const ours = withSectionEdit(xmlOf(await played([local])), planned.sections?.local, "[L]");
    if (theirs === undefined || ours === undefined) {
        tally.skipped++;
        return;
    }
    // Both deleting one element play as one delete: with a section edit beside them the sides differ and merge.
    const sameDelete =
        local.kind === "delete" && peer.kind === "delete" && local.elementId === peer.elementId;
    const oracle = xmlOf(await played(sameDelete ? [peer] : playOrder(local, peer)));
    const sides: CrossingEditSides = { base, ours, theirs };
    const merge = fuzz.mergeCrossingEdit(sides);
    const verdict = merge.kind === "merged" ? fuzz.admitMergedBpmn(merge, sides) : merge.kind;
    const path = merge.kind === "merged" ? (merge.byElement ? "element" : "line") : merge.kind;
    tally.outcomes[verdict] = (tally.outcomes[verdict] ?? 0) + 1;
    tally.paths[path] = (tally.paths[path] ?? 0) + 1;
    const admitted = merge.kind === "merged" && verdict === "admitted";
    // What the document holds afterwards; a refusal keeps the peer's text and tells of it.
    const written = admitted ? merge.text : merge.kind === "alreadyMerged" ? theirs : undefined;
    const deleteModify = deleteModifyOf(planned);
    if (deleteModify) {
        tally.deleteModify[deleteModify].cases++;
        if (written !== undefined) tally.deleteModify[deleteModify].written++;
    }
    const sectionsJudged = planned.sections ? sectionVerdict(sides, written) : undefined;
    if (sectionsJudged) tally.sectionEdits[sectionsJudged]++;
    if (planned.sections) tally.sectionEdits.cases++;
    const verdicts = bothChangedVerdicts(sides, written, oracle);
    tallyProperties(
        (tally.properties[written === undefined ? "refused" : path] ??= emptyPropertyTally()),
        verdicts,
    );
    const failedProperties = [...(verdicts ?? [])]
        .filter(([, propertyVerdict]) => propertyVerdict === "lost" || propertyVerdict === "mixed")
        .map(([property, propertyVerdict]) => `${propertyVerdict}:${property}`)
        .concat(
            sectionsJudged === "lost" || sectionsJudged === "mixed"
                ? [`${sectionsJudged}:sections`]
                : [],
        );
    if (!admitted) {
        if (failedProperties.length > 0)
            flag(tally, planned, seed, index, path, { properties: failedProperties });
        return;
    }
    let warnings: number;
    try {
        warnings = (await page.modeler.importXML(merge.text)).warnings?.length ?? 0;
    } catch {
        warnings = -1;
    }
    const notDocked = warnings < 0 ? [] : undockedConnections(page);
    const off = oracle === undefined ? undefined : labelsOffPlay(merge.text, oracle);
    const far = newFarLabels(sides, merge.text);
    tallyLabels(tally.labels, off, far);
    const offIds = [
        ...(off?.displaced ?? []),
        ...(off?.resized ?? []),
        ...(off?.unmatched ?? []),
        ...(off?.missing ?? []),
    ];
    if (path === "element") {
        tallyLabels(tally.elementLabels, off, far);
        if (offIds.length > 0 || far.length > 0) tally.elementLabelsOff++;
    }
    if (notDocked.length > 0) tally.undocked++;
    if (warnings !== 0) tally.importWarnings++;
    if (
        offIds.length === 0 &&
        far.length === 0 &&
        notDocked.length === 0 &&
        warnings === 0 &&
        failedProperties.length === 0
    ) {
        return;
    }
    flag(tally, planned, seed, index, path, {
        displaced: off?.displaced ?? [],
        resized: off?.resized ?? [],
        unmatched: off?.unmatched ?? [],
        missing: off?.missing ?? [],
        far,
        undocked: notDocked,
        warnings,
        properties: failedProperties,
        ...(DUMP && { texts: { base, ours, theirs, merged: merge.text, oracle } }),
    });
}

function flag(
    tally: FuzzTally,
    planned: PlannedCase,
    seed: number,
    index: number,
    path: string,
    found: Partial<FlaggedCase>,
): void {
    const entry: FlaggedCase = {
        index,
        relation: planned.relation,
        local: describeEdit(planned.local, planned.sections?.local),
        peer: describeEdit(planned.peer, planned.sections?.peer),
        path,
        displaced: [],
        resized: [],
        unmatched: [],
        missing: [],
        far: [],
        undocked: [],
        warnings: 0,
        properties: [],
        ...found,
    };
    tally.flagged.push(entry);
    console.log(`CROSSING_FUZZ_CASE ${JSON.stringify({ seed, ...entry })}`);
}

/** `same` for a delete against another edit of that element, `linked` against an edit of what it is linked to. */
function deleteModifyOf({ relation, local, peer }: PlannedCase): "same" | "linked" | undefined {
    const deletes = [local, peer].filter((edit) => edit.kind === "delete").length;
    if (deletes !== 1) return undefined;
    return relation === "same" ? "same" : relation === "linked" ? "linked" : undefined;
}

async function runSeed(page: Page, base: string, seed: number) {
    const drawCase = caseDrawer(page, mulberry32(seed));
    const tally = emptyFuzzTally();
    const sectionEditKinds = Object.keys(SECTION_EDITS) as SectionEdit[];
    for (let index = 0; index < CASES; index++) {
        // A stream of its own, so the cases' edits stay as without section edits.
        const random = mulberry32(seed * 104729 + index);
        const sectionEdit = () =>
            random() < SECTION_EDIT_SHARE
                ? sectionEditKinds[Math.floor(random() * sectionEditKinds.length)]
                : undefined;
        const sections = { local: sectionEdit(), peer: sectionEdit() };
        const planned = drawCase();
        await judgeCase(
            page,
            base,
            sections.local || sections.peer ? { ...planned, sections } : planned,
            seed,
            index,
            tally,
        );
    }
    return {
        kind: "fuzz",
        seed,
        cases: CASES,
        ...tally,
        violations: elementMergeViolations(countsOf(tally)),
    };
}

/** Every delete against every other edit of the element and of each element the delete removes with it, both ways. */
function deleteModifyPlan(page: Page): PlannedCase[] {
    const { editable, kindsOf, linked } = editablesOf(page);
    const childrenOf = (element: FuzzElement) =>
        editable.filter(
            (candidate) => candidate.businessObject?.$parent === element.businessObject,
        );
    const fixedDelta: Partial<Record<EditKind, Point>> = {
        move: { x: 40, y: 30 },
        labelMove: { x: 12, y: -9 },
        append: { x: 150, y: 60 },
    };
    const plan: PlannedCase[] = [];
    for (const element of editable.filter((candidate) => kindsOf(candidate).includes("delete"))) {
        const removes: FuzzEdit = {
            kind: "delete",
            elementId: element.id,
            delta: { x: 0, y: 0 },
            segment: 0,
        };
        const others = [...new Set([...linked(element), ...childrenOf(element)])].filter(
            (other) => other !== element && editable.includes(other),
        );
        for (const [other, relation] of [
            [element, "same"] as const,
            ...others.map((other) => [other, "linked"] as const),
        ]) {
            for (const kind of new Set(kindsOf(other))) {
                if (kind === "delete") continue;
                const modifies: FuzzEdit = {
                    kind,
                    elementId: other.id,
                    delta: fixedDelta[kind] ?? { x: 20, y: 30 },
                    segment: 0,
                };
                plan.push({ relation, local: removes, peer: modifies });
                plan.push({ relation, local: modifies, peer: removes });
            }
        }
    }
    return plan;
}

const PROPERTY_KINDS: Record<string, readonly EditKind[]> = {
    Start_1: ["rename", "attribute", "eventDefinition"],
    Task_Impl: ["rename", "attribute", "implementation"],
    Rule_1: ["rename", "implementation", "binding"],
    Call_1: ["rename", "callee", "binding"],
    Form_1: ["rename", "form", "binding"],
    Script_1: ["rename", "attribute", "script"],
};

// A flow has no free attribute to mark: the marker would warn on import.
const TEXT_KINDS: Record<string, readonly EditKind[]> = {
    Script_1: ["rename", "attribute", "script", "scriptInsert"],
    Flow_5: ["rename", "condition"],
};
const TEXT_EDITS: ReadonlySet<EditKind> = new Set(["script", "scriptInsert", "condition"]);

/**
 * Every pair of property edits of one element, both ways, each side also
 * marking the start tag; and each pair with an edit of a text that runs over
 * lines unmarked, which the line merge alone decides.
 */
function propertyEditsPlan(): PlannedCase[] {
    const pairs = (byElement: Record<string, readonly EditKind[]>, marked: boolean) =>
        Object.entries(byElement).flatMap(([elementId, kinds]) =>
            kinds.flatMap((local) =>
                kinds
                    .filter((peer) => marked || TEXT_EDITS.has(local) || TEXT_EDITS.has(peer))
                    .map((peer) => ({
                        relation: "same",
                        local: {
                            kind: local,
                            elementId,
                            delta: { x: 0, y: 0 },
                            segment: 0,
                            marked,
                        },
                        peer: { kind: peer, elementId, delta: { x: 0, y: 0 }, segment: 0, marked },
                    })),
            ),
        );
    return [...pairs(PROPERTY_KINDS, true), ...pairs(TEXT_KINDS, false)];
}

async function bootPage(xml = FUZZ_MODEL): Promise<{ page: Page; base: string; dispose(): void }> {
    const webview = await fuzz.WebviewUnderTest.boot(fuzz.bootstrap, { xml });
    const { surface } = webview;
    const page: Page = {
        registry: surface.get<ElementRegistry>("elementRegistry"),
        modeling: surface.get<FuzzModeling>("modeling"),
        moddle: surface.get<Page["moddle"]>("moddle"),
        modeler: surface.get<Modeler>("bpmnjs"),
        written: xml === FUZZ_MODEL ? withSections : (exported) => exported,
    };
    const base = page.written((await page.modeler.saveXML({ format: true })).xml ?? "");
    if (xml === FUZZ_MODEL) {
        expect(base).toContain(`<![CDATA[${SECTION_SCRIPT}]]>`);
        expect(base.match(/<!--/g)).toHaveLength(SECTIONS.length - 1);
    }
    expect((await page.modeler.importXML(base)).warnings?.length ?? 0).toBe(0);
    return { page, base, dispose: () => webview.dispose() };
}

async function publish(name: string, result: { flagged: readonly unknown[] }, line: string) {
    console.log(`${line} ${JSON.stringify({ ...result, flagged: result.flagged.length })}`);
    if (OUT_DIR) {
        await commands.writeFile(`${OUT_DIR}/${name}.json`, `${JSON.stringify(result, null, 2)}\n`);
    }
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
                const { page, base, dispose } = await bootPage();
                try {
                    const result = {
                        ...(await runSeed(page, base, seed)),
                        wallS: Math.round((performance.now() - startedAt) / 1000),
                    };
                    await publish(`fuzz-seed${seed}`, result, "CROSSING_FUZZ_RESULT");

                    expect(result.labels.judged).toBe(result.labels.cleanMerges);
                    expect(result.skipped).toBeLessThan(CASES * MAX_SKIPPED_SHARE);
                    expect(result.violations).toEqual([]);
                    expect(result.sectionEdits.cases).toBeGreaterThan(0);
                    expect(result.sectionEdits.lost + result.sectionEdits.mixed).toBe(0);
                    // A section edit leaves the text well-formed.
                    expect(result.outcomes.unreadableDocument).toBeUndefined();
                } finally {
                    dispose();
                }
            },
        );

        it(
            "refuses every delete against a change of the same element",
            { timeout: 3_600_000 },
            async () => {
                const startedAt = performance.now();
                const { page, base, dispose } = await bootPage();
                try {
                    const plan = deleteModifyPlan(page);
                    const tally = emptyFuzzTally();
                    for (const [index, planned] of plan.entries()) {
                        await judgeCase(page, base, planned, DELETE_MODIFY_SEED, index, tally);
                    }
                    const result = {
                        kind: "deleteModify",
                        cases: plan.length,
                        ...tally,
                        violations: elementMergeViolations(countsOf(tally)),
                        wallS: Math.round((performance.now() - startedAt) / 1000),
                    };
                    await publish("fuzz-delete-modify", result, "CROSSING_FUZZ_DELETE_MODIFY");

                    expect(result.deleteModify.same.cases).toBeGreaterThan(0);
                    expect(result.skipped).toBe(0);
                    expect(result.violations).toEqual([]);
                } finally {
                    dispose();
                }
            },
        );

        it(
            "keeps or refuses every pair of property edits of one element whole",
            { timeout: 3_600_000 },
            async () => {
                const startedAt = performance.now();
                const { page, base, dispose } = await bootPage(PROPERTY_MODEL);
                try {
                    const plan = propertyEditsPlan();
                    const tally = emptyFuzzTally();
                    for (const [index, planned] of plan.entries()) {
                        await judgeCase(page, base, planned, PROPERTY_EDITS_SEED, index, tally);
                    }
                    const result = {
                        kind: "propertyEdits",
                        cases: plan.length,
                        ...tally,
                        violations: elementMergeViolations(countsOf(tally)),
                        wallS: Math.round((performance.now() - startedAt) / 1000),
                    };
                    await publish("fuzz-property-edits", result, "CROSSING_FUZZ_PROPERTY_EDITS");

                    expect(result.skipped).toBe(0);
                    expect(result.paths.element).toBeGreaterThan(0);
                    expect(result.violations).toEqual([]);
                } finally {
                    dispose();
                }
            },
        );
    },
);

import { describe, expect, it } from "vitest";
import { expectLinearTime } from "../../testing/linearTime";

import { flowsWithMovedEnd } from "./flowsWithMovedEnd";

const shape = (x: number) =>
    `<bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1">\n  <dc:Bounds x="${x}" y="80" width="100" height="80" />\n</bpmndi:BPMNShape>\n`;

describe("flowsWithMovedEnd", () => {
    it("reads the flows and data associations at a moved shape", () => {
        const flows = [
            '<bpmn:sequenceFlow id="Flow_1" sourceRef="Start_1" targetRef="Task_1" />',
            '<bpmn:sequenceFlow id="Flow_2" sourceRef="Start_1" targetRef="End_1" />',
            '<bpmn:task id="Task_1">',
            '  <bpmn:dataInputAssociation id="Input_1">',
            "    <bpmn:sourceRef>Store_1</bpmn:sourceRef>",
            "  </bpmn:dataInputAssociation>",
            "</bpmn:task>",
            '<bpmn:task id="Task_2">',
            '  <bpmn:dataOutputAssociation id="Output_1">',
            "    <bpmn:targetRef> Task_1 </bpmn:targetRef>",
            "  </bpmn:dataOutputAssociation>",
            "</bpmn:task>",
        ].join("\n");

        expect(
            flowsWithMovedEnd(`${flows}\n${shape(240)}`, [
                { text: `${flows}\n${shape(260)}`, baseIdOf: (id) => id },
                { text: `${flows}\n${shape(240)}`, baseIdOf: (id) => id },
            ]),
        ).toEqual([new Set(["Flow_1", "Input_1", "Output_1"]), new Set()]);
    });

    // A tag that never closes must not make a later match rescan the text up to its end.
    it.each([
        ["shapes", "", "<bpmndi:BPMNShape ", 6_000],
        ["flow start tags", shape(260), "<a ", 30_000],
        ["flow start tags with many ends", shape(260), '<a sourceRef=""', 7_000],
        ["data associations", shape(260), "<bpmn:dataInputAssociation ", 4_000],
    ])("reads %s that never close in linear time", (_, moved, unclosedTag, repeat) => {
        expectLinearTime((times) => {
            const unclosed = unclosedTag.repeat(times);
            flowsWithMovedEnd(`${shape(240)}${unclosed}`, [
                { text: `${moved}${unclosed}`, baseIdOf: (id) => id },
            ]);
        }, repeat);
    });
});

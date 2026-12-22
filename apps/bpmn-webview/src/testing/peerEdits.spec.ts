import { describe, expect, it } from "vitest";

import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import {
    addBendpoint,
    appendTask,
    foreignSerialization,
    moveShape,
    moveShapeWithEdges,
    nameIn,
    removeAppendedTask,
    renameElement,
    replaceTaskType,
    setDocumentation,
    shapePositionIn,
} from "./peerEdits";

function changedLines(before: string, after: string): string[] {
    const beforeLines = before.split("\n");
    return after.split("\n").filter((line, index) => line !== beforeLines[index]);
}

describe("a live-sync peer's edits as text", () => {
    it("renames one element in place", () => {
        const renamed = renameElement(
            C7_ORDER_PROCESS_XML,
            "Task_CheckOrder",
            'Check "big" & <rush>',
        );

        expect(changedLines(C7_ORDER_PROCESS_XML, renamed)).toEqual([
            '    <bpmn:userTask id="Task_CheckOrder" name="Check &quot;big&quot; &amp; &lt;rush&gt;">',
        ]);
    });

    it("adds a name to an element without one", () => {
        const renamed = renameElement(C7_ORDER_PROCESS_XML, "Flow_ToShip", "Valid $&");

        expect(changedLines(C7_ORDER_PROCESS_XML, renamed)).toEqual([
            '    <bpmn:sequenceFlow id="Flow_ToShip" name="Valid $&amp;" sourceRef="Task_CheckOrder" targetRef="Task_ShipOrder" />',
        ]);
    });

    it("moves a shape and its label, and leaves the other shapes alone", () => {
        const moved = moveShape(C7_ORDER_PROCESS_XML, "StartEvent_OrderReceived", 40, -20.5);

        expect(changedLines(C7_ORDER_PROCESS_XML, moved)).toEqual([
            '        <dc:Bounds x="192" y="161.5" width="36" height="36" />',
            '          <dc:Bounds x="174" y="204.5" width="73" height="14" />',
        ]);
    });

    it("reads an element's name and a shape's position back", () => {
        const edited = moveShape(
            renameElement(C7_ORDER_PROCESS_XML, "Task_CheckOrder", 'Check "big" & <rush>'),
            "Task_ShipOrder",
            10,
            -20,
        );

        expect(nameIn(edited, "Task_CheckOrder")).toBe('Check "big" & <rush>');
        expect(nameIn('<bpmn:task id="Task_A" name="&#34;A&#34; &#38;amp;" />', "Task_A")).toBe(
            '"A" &amp;',
        );
        expect(nameIn('<bpmn:task id="Task_A" name="Pr&#xFC;fung" />', "Task_A")).toBe("Prüfung");
        expect(shapePositionIn(edited, "Task_ShipOrder")).toEqual({ x: 410, y: 140 });
    });

    it("reads nothing for an unnamed element and for one the text lacks or draws not", () => {
        expect(nameIn(C7_ORDER_PROCESS_XML, "Flow_ToShip")).toBeUndefined();
        expect(nameIn(C7_ORDER_PROCESS_XML, "Task_Missing")).toBeUndefined();
        expect(shapePositionIn(C7_ORDER_PROCESS_XML, "Flow_ToShip")).toBeUndefined();
    });

    it("names an element or shape it cannot find", () => {
        expect(() => renameElement(C7_ORDER_PROCESS_XML, "Task_Missing", "x")).toThrow(
            'No element with id "Task_Missing"',
        );
        expect(() => moveShape(C7_ORDER_PROCESS_XML, "Task_Missing", 1, 1)).toThrow(
            'No shape for "Task_Missing"',
        );
    });

    it("serializes without the Camunda package: its namespace and attributes stay, after the BPMN ones", async () => {
        const camundaFirst = C7_ORDER_PROCESS_XML.replace(
            ' xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:camunda="http://camunda.org/schema/1.0/bpmn"',
            ' xmlns:camunda="http://camunda.org/schema/1.0/bpmn" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI"',
        ).replace(
            'name="Ship order" camunda:class="com.example.ShipOrder"',
            'camunda:class="com.example.ShipOrder" name="Ship order"',
        );

        const foreign = await foreignSerialization(camundaFirst);

        expect(changedLines(camundaFirst, foreign)).toHaveLength(2);
        expect(foreign).toBe(C7_ORDER_PROCESS_XML);
    });

    it("documents an element as its first child, and replaces its documentation", () => {
        const documented = setDocumentation(C7_ORDER_PROCESS_XML, "Task_CheckOrder", "why <now>");

        expect(changedLines(C7_ORDER_PROCESS_XML, documented)[0]).toBe(
            "      <bpmn:documentation>why &lt;now&gt;</bpmn:documentation>",
        );
        expect(setDocumentation(documented, "Task_CheckOrder", "later")).toBe(
            setDocumentation(C7_ORDER_PROCESS_XML, "Task_CheckOrder", "later"),
        );
        expect(setDocumentation('  <bpmn:task id="Task_A" />', "Task_A", "x")).toBe(
            '  <bpmn:task id="Task_A">\n    <bpmn:documentation>x</bpmn:documentation>\n  </bpmn:task>',
        );
    });

    it("moves a shape with the ends of its flows", () => {
        const moved = moveShapeWithEdges(C7_ORDER_PROCESS_XML, "Task_CheckOrder", 0, 40);

        expect(changedLines(C7_ORDER_PROCESS_XML, moved)).toEqual([
            '        <dc:Bounds x="240" y="200" width="100" height="80" />',
            '        <di:waypoint x="240" y="240" />',
            '        <di:waypoint x="340" y="240" />',
        ]);
    });

    it("adds a bend point between a flow's ends", () => {
        const bent = addBendpoint(C7_ORDER_PROCESS_XML, "Flow_ToShip", 30);

        expect(bent.split("\n")).toContain('        <di:waypoint x="370" y="230" />');
        expect(bent.split("\n").length).toBe(C7_ORDER_PROCESS_XML.split("\n").length + 1);
    });

    it("replaces a task's kind, moving it last in its process and naming its shape anew", () => {
        const replaced = replaceTaskType(
            C7_ORDER_PROCESS_XML,
            "Task_CheckOrder",
            "manualTask",
            "Activity_X_di",
        );
        const lines = replaced.split("\n");

        expect(lines.indexOf('    <bpmn:manualTask id="Task_CheckOrder" name="Check order">')).toBe(
            lines.indexOf("  </bpmn:process>") - 4,
        );
        expect(lines).toContain("    </bpmn:manualTask>");
        expect(lines).toContain(
            '      <bpmndi:BPMNShape id="Activity_X_di" bpmnElement="Task_CheckOrder">',
        );
        expect(replaced).not.toContain("userTask");
    });

    describe("in a text that nests subprocesses and holds tags in a comment and a script", () => {
        const NESTED = [
            '<bpmn:definitions id="D">',
            '  <bpmn:process id="P">',
            '    <!-- <bpmn:subProcess id="Ghost"> a < b -->',
            '    <bpmn:startEvent id="S" />',
            '    <bpmn:scriptTask id="Script" name="a">',
            '      <bpmn:script><![CDATA[ if (a <b && c > 1) { x = "<foo id=\'1\'><bar id="2">" } ]]></bpmn:script>',
            "    </bpmn:scriptTask>",
            '    <bpmn:task id="InProcess" />',
            '    <bpmn:subProcess id="Outer">',
            '      <bpmn:task id="InOuter" />',
            '      <bpmn:subProcess id="Inner">',
            '        <bpmn:task id="InInner" />',
            "      </bpmn:subProcess>",
            '      <bpmn:task id="AfterInner" />',
            "    </bpmn:subProcess>",
            '    <bpmn:task id="AfterOuter" />',
            "  </bpmn:process>",
            '  <bpmndi:BPMNPlane id="Plane" bpmnElement="P">',
            ...["InProcess", "InOuter", "InInner", "AfterInner", "AfterOuter"].map(
                (id) =>
                    `    <bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}"><dc:Bounds x="0" y="0" width="100" height="80" /></bpmndi:BPMNShape>`,
            ),
            "  </bpmndi:BPMNPlane>",
            "</bpmn:definitions>",
        ].join("\n");

        it.each([
            ["InProcess", "P"],
            ["InOuter", "Outer"],
            ["InInner", "Inner"],
            ["AfterInner", "Outer"],
            ["AfterOuter", "P"],
        ])("appends to %s in its own container, %s", (source, container) => {
            const text = appendTask(NESTED, source, { task: "T_new", flow: "F_new" }, "new", 90);
            const lines = text.split("\n");
            const newFlow = lines.findIndex((line) => line.includes('id="F_new"'));
            const open = lines.findIndex((line) => line.includes(`id="${container}"`));
            const indent = lines[open].match(/^ */)?.[0];

            // The new elements are the last children, right before the container's end tag.
            expect(lines[newFlow + 1]).toBe(
                `${indent}</bpmn:${container === "P" ? "process" : "subProcess"}>`,
            );
            expect(lines.slice(open + 1, newFlow).join("\n")).toContain(`id="${source}"`);
        });
    });

    it("appends a task with its flow and drawings, and removes them again", () => {
        const ids = { task: "Task_P1_1", flow: "Flow_P1_1" };
        const appended = appendTask(C7_ORDER_PROCESS_XML, "Task_ShipOrder", ids, "[P1_1]", -120);

        expect(changedLines(C7_ORDER_PROCESS_XML, appended)).toContain(
            "      <bpmn:outgoing>Flow_P1_1</bpmn:outgoing>",
        );
        expect(appended).toContain(
            [
                '    <bpmn:task id="Task_P1_1" name="[P1_1]">',
                "      <bpmn:incoming>Flow_P1_1</bpmn:incoming>",
                "    </bpmn:task>",
                '    <bpmn:sequenceFlow id="Flow_P1_1" sourceRef="Task_ShipOrder" targetRef="Task_P1_1" />',
                "  </bpmn:process>",
            ].join("\n"),
        );
        expect(appended).toContain('<dc:Bounds x="400" y="40" width="100" height="80" />');
        expect(appended).toContain(
            [
                '        <di:waypoint x="450" y="160" />',
                '        <di:waypoint x="450" y="120" />',
                "      </bpmndi:BPMNEdge>",
                "    </bpmndi:BPMNPlane>",
            ].join("\n"),
        );
        expect(removeAppendedTask(appended, "Task_P1_1")).toBe(C7_ORDER_PROCESS_XML);
    });
});

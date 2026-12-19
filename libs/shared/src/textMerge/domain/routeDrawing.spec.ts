import { describe, expect, it } from "vitest";

import { base, oursBent, oursMovedSource, threeTasks } from "../../testing/flowRouteDrawings";
import { isHorizontalAt, routeDrawing, routeLines } from "./routeDrawing";

const LABELLED_EVENT = `<bpmn:definitions>
  <bpmn:process id="Process_1">
    <bpmn:startEvent id="Start" name="Go" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="Start_di" bpmnElement="Start">
        <dc:Bounds x="100" y="100" width="36" height="36" />
        <bpmndi:BPMNLabel>
          <dc:Bounds x="108" y="143" width="20" height="14" />
        </bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Sub_di" bpmnElement="Sub" isExpanded="true">
        <dc:Bounds x="200" y="80" width="350" height="200" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

const pool = (horizontal: string) => `<bpmn:definitions>
  <bpmn:collaboration id="Collaboration_1">
    <bpmn:participant id="Pool" processRef="Process_1" />
  </bpmn:collaboration>
  <bpmn:process id="Process_1">
    <bpmn:task id="Task_A" />
  </bpmn:process>
  <bpmn:process id="Process_2">
    <bpmn:task id="Task_Z" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Collaboration_1">
      <bpmndi:BPMNShape id="Pool_di" bpmnElement="Pool"${horizontal}>
        <dc:Bounds x="0" y="0" width="600" height="250" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

const COLLABORATION = `<bpmn:definitions id="Definitions_1">
  <bpmn:collaboration id="Collaboration_1">
    <bpmn:participant id="Pool_A" processRef="Process_A" />
    <bpmn:participant id="Pool_Empty" />
    <bpmn:messageFlow id="Message_Flow" sourceRef="Task_A" targetRef="Pool_Empty" />
  </bpmn:collaboration>
  <bpmn:process id="Process_A">
    <bpmn:documentation>no id</bpmn:documentation>
    <bpmn:task id="Task_A" />
    <bpmn:endEvent id="End_A" />
    <bpmn:sequenceFlow id="Flow_A" sourceRef="Task_A" targetRef="End_A" />
    <bpmn:sequenceFlow id="Flow_Short" sourceRef="Task_A" targetRef="End_A" />
    <bpmn:sequenceFlow id="Flow_Empty" sourceRef="Task_A" targetRef="End_A" />
    <bpmn:sequenceFlow id="No_Target" sourceRef="Task_A" />
    <bpmn:sequenceFlow id="No_Source" targetRef="End_A" />
  </bpmn:process>
  <bpmn:process id="Process_B" />
  <bpmn:message id="Message_1" />
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Collaboration_1">
      <bpmndi:BPMNShape id="Pool_A_di" bpmnElement="Pool_A" isHorizontal="false">
        <dc:Bounds x="0" y="0" width="300" height="600" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Nameless_di">
        <dc:Bounds x="1" y="2" width="3" height="4" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_A_di" bpmnElement="Task_A">
        <bpmndi:BPMNLabel />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Flow_A_di" bpmnElement="Flow_A">
        <di:waypoint x="10" y="20" />
        <di:waypoint x="30" y="40" />
        <bpmndi:BPMNLabel>
          <dc:Bounds x="5" y="6" width="7" height="8" />
        </bpmndi:BPMNLabel>
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNShape id="Ghost_di" bpmnElement="Ghost" />
      <bpmndi:BPMNEdge id="Flow_Short_di" bpmnElement="Flow_Short">
        <di:extension></di:extension>
        <di:waypoint x="50" y="60" />
        <bpmndi:BPMNLabel>
          <dc:Bounds x="9" y="10" width="11" height="12" />
        </bpmndi:BPMNLabel>
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_Empty_di" bpmnElement="Flow_Empty"></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Nameless_Edge_di">
        <di:waypoint x="70" y="80" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Closed_di" bpmnElement="Closed" />
      <di:waypoint x="90" y="100" />
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

describe("routeDrawing", () => {
    it("reads each element, flow, shape and route of a collaboration once, and nothing else", () => {
        const drawing = routeDrawing(COLLABORATION);
        const at = (snippet: string) => COLLABORATION.indexOf(snippet);

        expect(drawing.types).toEqual(
            new Map([
                ["Definitions_1", "definitions"],
                ["Collaboration_1", "collaboration"],
                ["Pool_A", "participant"],
                ["Pool_Empty", "participant"],
                ["Message_Flow", "messageFlow"],
                ["Process_A", "process"],
                ["Task_A", "task"],
                ["End_A", "endEvent"],
                ["Flow_A", "sequenceFlow"],
                ["Flow_Short", "sequenceFlow"],
                ["Flow_Empty", "sequenceFlow"],
                ["No_Target", "sequenceFlow"],
                ["No_Source", "sequenceFlow"],
                ["Process_B", "process"],
                ["Message_1", "message"],
            ]),
        );
        expect(drawing.flows).toEqual(
            new Map([
                ["Message_Flow", { type: "messageFlow", source: "Task_A", target: "Pool_Empty" }],
                ["Flow_A", { type: "sequenceFlow", source: "Task_A", target: "End_A" }],
                ["Flow_Short", { type: "sequenceFlow", source: "Task_A", target: "End_A" }],
                ["Flow_Empty", { type: "sequenceFlow", source: "Task_A", target: "End_A" }],
            ]),
        );
        expect(drawing.processOf).toEqual(
            new Map(
                [
                    "Task_A",
                    "End_A",
                    "Flow_A",
                    "Flow_Short",
                    "Flow_Empty",
                    "No_Target",
                    "No_Source",
                ].map((id) => [id, "Process_A"]),
            ),
        );
        expect(drawing.poolOf).toEqual(new Map([["Process_A", "Pool_A"]]));
        expect(drawing.shapes).toEqual(
            new Map([
                [
                    "Pool_A",
                    {
                        bounds: { x: 0, y: 0, width: 300, height: 600 },
                        expanded: false,
                        horizontal: false,
                    },
                ],
            ]),
        );
        expect(drawing.edges).toEqual(
            new Map([
                [
                    "Flow_A",
                    {
                        points: [
                            { x: 10, y: 20 },
                            { x: 30, y: 40 },
                        ],
                        start: at('<di:waypoint x="10"'),
                        end:
                            at('<di:waypoint x="30" y="40" />') +
                            '<di:waypoint x="30" y="40" />'.length,
                        firstTag: '<di:waypoint x="10" y="20" />',
                        separator: "\n        ",
                    },
                ],
                [
                    "Flow_Short",
                    {
                        points: [{ x: 50, y: 60 }],
                        start: at('<di:waypoint x="50"'),
                        end:
                            at('<di:waypoint x="50" y="60" />') +
                            '<di:waypoint x="50" y="60" />'.length,
                        firstTag: '<di:waypoint x="50" y="60" />',
                        separator: "\n",
                    },
                ],
            ]),
        );
    });

    it("reads a pool no shape draws as horizontal", () => {
        const undrawn = COLLABORATION.replace(
            /\s*<bpmndi:BPMNShape id="Pool_A_di"[\s\S]*?<\/bpmndi:BPMNShape>/,
            "",
        );

        expect(isHorizontalAt(routeDrawing(undrawn), "Task_A")).toBe(true);
        expect(isHorizontalAt(routeDrawing(COLLABORATION), "Task_A")).toBe(false);
    });

    it("reads a shape's own bounds, not its label's", () => {
        const drawing = routeDrawing(LABELLED_EVENT);

        expect(drawing.shapes.get("Start")).toEqual({
            bounds: { x: 100, y: 100, width: 36, height: 36 },
            expanded: false,
            horizontal: true,
        });
        expect(drawing.shapes.get("Sub")?.expanded).toBe(true);
        expect(drawing.types.get("Start")).toBe("startEvent");
    });

    it("reads a flow's ends and its route, where its waypoints stand and how the first is written", () => {
        const drawing = routeDrawing(oursBent);
        const edge = drawing.edges.get("Flow_1");
        const firstTag = '<di:waypoint x="200" y="140" />';

        expect(drawing.flows.get("Flow_1")).toEqual({
            type: "sequenceFlow",
            source: "Task_A",
            target: "Task_B",
        });
        expect(edge?.points).toEqual([
            { x: 200, y: 140 },
            { x: 250, y: 170 },
            { x: 300, y: 140 },
        ]);
        expect(edge?.firstTag).toBe(firstTag);
        expect(edge?.separator).toBe("\n        ");
        expect(oursBent.slice(edge?.start, edge?.end)).toBe(
            [firstTag, '<di:waypoint x="250" y="170" />', '<di:waypoint x="300" y="140" />'].join(
                "\n        ",
            ),
        );
    });

    it.each([
        ["a pool without a direction", "", true],
        ["a horizontal pool", ' isHorizontal="true"', true],
        ["a vertical pool", ' isHorizontal="false"', false],
    ])("reads an element in %s as laid that way", (_case, attribute, horizontal) => {
        expect(isHorizontalAt(routeDrawing(pool(attribute)), "Task_A")).toBe(horizontal);
    });

    it("reads an element of a process no pool draws as horizontal", () => {
        expect(isHorizontalAt(routeDrawing(pool(' isHorizontal="false"')), "Task_Z")).toBe(true);
        expect(isHorizontalAt(routeDrawing(base), "Task_A")).toBe(true);
    });
});

describe("routeLines", () => {
    it("is the base's for a side that changed no edge or waypoint line", () => {
        const renamed = base.replace(
            '<bpmn:task id="Task_A" />',
            '<bpmn:task id="Task_A" name="A" />',
        );
        const movedOther = threeTasks({ other: [500, 300] });

        expect(routeLines(renamed)).toBe(routeLines(base));
        expect(routeLines(movedOther)).toBe(routeLines(base));
        expect(routeLines(oursMovedSource)).not.toBe(routeLines(base));
    });
});

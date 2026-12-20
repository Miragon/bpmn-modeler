import { BpmnModdle } from "bpmn-moddle";
import { describe, expect, it } from "vitest";

import type { ModdleElement } from "@miragon/bpmn-modeler-diff/domain";

import {
    comparePeerChange,
    isTakenList,
    type PeerChange,
    type PeerEdit,
    patchHolds,
    type TakenValue,
} from "./peerChange";

const NS =
    'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" ' +
    'xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" ' +
    'xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" ' +
    'xmlns:di="http://www.omg.org/spec/DD/20100524/DI"';

/** A process with an external-label event, a task, a gateway and two flows. */
const PROCESS = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NS} id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:startEvent id="Start_1" name="Start" />
    <bpmn:task id="Task_1" name="Task" />
    <bpmn:exclusiveGateway id="Gateway_1" />
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Start_1" targetRef="Task_1" />
    <bpmn:sequenceFlow id="Flow_2" sourceRef="Task_1" targetRef="Gateway_1" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram_1">
    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="Start_1_di" bpmnElement="Start_1">
        <dc:Bounds x="100" y="100" width="36" height="36" />
        <bpmndi:BPMNLabel>
          <dc:Bounds x="106" y="143" width="24" height="14" />
        </bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1">
        <dc:Bounds x="200" y="78" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Gateway_1_di" bpmnElement="Gateway_1">
        <dc:Bounds x="350" y="93" width="50" height="50" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1">
        <di:waypoint x="136" y="118" />
        <di:waypoint x="200" y="118" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_2_di" bpmnElement="Flow_2">
        <di:waypoint x="300" y="118" />
        <di:waypoint x="350" y="118" />
      </bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

/** A pool with two lanes and an expanded sub-process with a task inside. */
const POOL = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NS} id="Definitions_2" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:collaboration id="Collaboration_1">
    <bpmn:participant id="Pool_1" name="Pool" processRef="Process_2" />
  </bpmn:collaboration>
  <bpmn:process id="Process_2" isExecutable="true">
    <bpmn:laneSet id="LaneSet_1">
      <bpmn:lane id="Lane_1" name="Upper">
        <bpmn:flowNodeRef>Task_A</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Sub_1</bpmn:flowNodeRef>
      </bpmn:lane>
      <bpmn:lane id="Lane_2" name="Lower">
        <bpmn:flowNodeRef>Task_B</bpmn:flowNodeRef>
      </bpmn:lane>
    </bpmn:laneSet>
    <bpmn:task id="Task_A" name="A" />
    <bpmn:task id="Task_B" name="B" />
    <bpmn:subProcess id="Sub_1" name="Sub">
      <bpmn:task id="Task_In" name="Inner" />
    </bpmn:subProcess>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram_2">
    <bpmndi:BPMNPlane id="Plane_2" bpmnElement="Collaboration_1">
      <bpmndi:BPMNShape id="Pool_1_di" bpmnElement="Pool_1" isHorizontal="true">
        <dc:Bounds x="0" y="0" width="800" height="400" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Lane_1_di" bpmnElement="Lane_1" isHorizontal="true">
        <dc:Bounds x="30" y="0" width="770" height="200" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Lane_2_di" bpmnElement="Lane_2" isHorizontal="true">
        <dc:Bounds x="30" y="200" width="770" height="200" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_A_di" bpmnElement="Task_A">
        <dc:Bounds x="100" y="60" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_B_di" bpmnElement="Task_B">
        <dc:Bounds x="100" y="260" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Sub_1_di" bpmnElement="Sub_1" isExpanded="true">
        <dc:Bounds x="300" y="20" width="300" height="160" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_In_di" bpmnElement="Task_In">
        <dc:Bounds x="350" y="60" width="100" height="80" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

interface ParsingModdle {
    fromXML(xml: string, type: string): Promise<{ rootElement: unknown }>;
}

const moddle = BpmnModdle() as unknown as ParsingModdle;

async function parse(xml: string): Promise<ModdleElement> {
    const { rootElement } = await moddle.fromXML(xml, "bpmn:Definitions");
    return rootElement as unknown as ModdleElement;
}

const key = (element: ModdleElement): string =>
    element.id ?? `${element.$type}@${(element.bpmnElement as ModdleElement | undefined)?.id}`;

function describeTaken(value: TakenValue): string {
    if (isTakenList(value)) return `[${value.map(describeTaken).join(",")}]`;
    if (typeof value !== "object") return String(value);
    if (value.kind === "live") return `${value.contained ? "live" : "ref"} ${key(value.element)}`;
    const properties = Object.entries(value.properties).map(
        ([name, property]) => `${name}:${describeTaken(property)}`,
    );
    const attrs = Object.entries(value.attrs).map(([name, attr]) => `${name}:${attr}`);
    return `${value.type}{${[...properties, ...attrs].join(" ")}}`;
}

function describeEdit(edit: PeerEdit): string {
    switch (edit.kind) {
        case "name":
            return `name ${key(edit.element)}=${edit.name ?? "(none)"}`;
        case "bounds": {
            const { x, y, width, height } = edit.bounds;
            return `bounds ${key(edit.di)} ${x},${y},${width},${height}`;
        }
        case "waypoints":
            return `waypoints ${key(edit.di)} ${edit.waypoints.map(({ x, y }) => `${x},${y}`).join(" ")}`;
        case "label": {
            const bounds = edit.label?.bounds;
            const text = edit.label
                ? bounds
                    ? `${bounds.x},${bounds.y},${bounds.width},${bounds.height}`
                    : "no bounds"
                : "none";
            return `label ${key(edit.di)} ${text}`;
        }
        case "list":
            return `list ${key(edit.owner)}.${edit.property} ${edit.members.map(key).join(" ")}`;
        case "property":
            return `property ${key(edit.element)}.${edit.property}=${describeTaken(edit.value)}`;
    }
}

function describeChange(change: PeerChange<ModdleElement>): string[] {
    if (change.kind === "full") {
        return [`full: ${change.reason}`];
    }
    return change.edits.map(describeEdit);
}

async function compared(live: string, incoming: string) {
    const liveTree = await parse(live);
    const incomingTree = await parse(incoming);
    return { change: comparePeerChange(liveTree, incomingTree), liveTree, incomingTree };
}

function edited(xml: string, ...replacements: readonly [string, string][]): string {
    return replacements.reduce((text, [from, to]) => {
        if (!text.includes(from)) throw new Error(`fixture lacks ${from}`);
        return text.replace(from, to);
    }, xml);
}

/** PROCESS with `body` inside its task. */
const withTask = (body: string): string =>
    edited(PROCESS, [
        '<bpmn:task id="Task_1" name="Task" />',
        `<bpmn:task id="Task_1" name="Task">\n      ${body}\n    </bpmn:task>`,
    ]);

/** PROCESS with `body` inside its start event. */
const withStartBody = (body: string): string =>
    edited(PROCESS, [
        '<bpmn:startEvent id="Start_1" name="Start" />',
        `<bpmn:startEvent id="Start_1" name="Start">\n      ${body}\n    </bpmn:startEvent>`,
    ]);

/** PROCESS whose start event holds a timer with `body`. */
const withTimer = (body: string): string =>
    withStartBody(`<bpmn:timerEventDefinition id="Timer_1">${body}</bpmn:timerEventDefinition>`);

/** POOL with every flow node of the upper lane moved into the lower one. */
const EMPTIED_LANE = edited(
    POOL,
    [
        "<bpmn:flowNodeRef>Task_A</bpmn:flowNodeRef>\n        <bpmn:flowNodeRef>Sub_1</bpmn:flowNodeRef>\n      ",
        "",
    ],
    [
        "<bpmn:flowNodeRef>Task_B</bpmn:flowNodeRef>",
        "<bpmn:flowNodeRef>Task_B</bpmn:flowNodeRef>\n        <bpmn:flowNodeRef>Task_A</bpmn:flowNodeRef>\n        <bpmn:flowNodeRef>Sub_1</bpmn:flowNodeRef>",
    ],
);

// moddle drops an element whose id it has seen; two DI elements without one both stay.
const TWICE_DRAWN = edited(PROCESS.replace(' id="Task_1_di"', ""), [
    '      <bpmndi:BPMNShape id="Gateway_1_di"',
    '      <bpmndi:BPMNShape bpmnElement="Task_1">\n        <dc:Bounds x="200" y="78" width="100" height="80" />\n      </bpmndi:BPMNShape>\n      <bpmndi:BPMNShape id="Gateway_1_di"',
]);

describe("comparePeerChange", () => {
    it.each<{ name: string; live: string; incoming: string; edits: string[] }>([
        { name: "finds nothing in the same text", live: PROCESS, incoming: PROCESS, edits: [] },
        {
            name: "finds a rename",
            live: PROCESS,
            incoming: edited(PROCESS, ['name="Task"', 'name="Renamed"']),
            edits: ["name Task_1=Renamed"],
        },
        {
            name: "finds a name removed and one given",
            live: PROCESS,
            incoming: edited(
                PROCESS,
                ['<bpmn:task id="Task_1" name="Task" />', '<bpmn:task id="Task_1" />'],
                [
                    '<bpmn:exclusiveGateway id="Gateway_1" />',
                    '<bpmn:exclusiveGateway id="Gateway_1" name="Ok?" />',
                ],
            ),
            edits: ["name Task_1=(none)", "name Gateway_1=Ok?"],
        },
        {
            name: "finds a move with its flows",
            live: PROCESS,
            incoming: edited(
                PROCESS,
                ['<dc:Bounds x="200" y="78"', '<dc:Bounds x="210" y="98"'],
                ['<di:waypoint x="200" y="118" />', '<di:waypoint x="210" y="138" />'],
            ),
            edits: ["bounds Task_1_di 210,98,100,80", "waypoints Flow_1_di 136,118 210,138"],
        },
        {
            name: "finds a resize",
            live: PROCESS,
            incoming: edited(PROCESS, ['width="100" height="80"', 'width="140" height="90"']),
            edits: ["bounds Task_1_di 200,78,140,90"],
        },
        {
            name: "finds a waypoint added",
            live: PROCESS,
            incoming: edited(PROCESS, [
                '<di:waypoint x="350" y="118" />',
                '<di:waypoint x="325" y="118" />\n        <di:waypoint x="350" y="118" />',
            ]),
            edits: ["waypoints Flow_2_di 300,118 325,118 350,118"],
        },
        {
            name: "finds a label moved",
            live: PROCESS,
            incoming: edited(PROCESS, ['x="106" y="143"', 'x="90" y="150"']),
            edits: ["label Start_1_di 90,150,24,14"],
        },
        {
            name: "finds a label removed",
            live: PROCESS,
            incoming: edited(PROCESS, [
                '<bpmndi:BPMNLabel>\n          <dc:Bounds x="106" y="143" width="24" height="14" />\n        </bpmndi:BPMNLabel>\n',
                "",
            ]),
            edits: ["label Start_1_di none"],
        },
        {
            name: "finds a label given and one without bounds",
            live: edited(PROCESS, [
                '<bpmndi:BPMNLabel>\n          <dc:Bounds x="106" y="143" width="24" height="14" />\n        </bpmndi:BPMNLabel>\n',
                "",
            ]),
            incoming: edited(PROCESS, [
                '<bpmndi:BPMNLabel>\n          <dc:Bounds x="106" y="143" width="24" height="14" />\n        </bpmndi:BPMNLabel>\n',
                "<bpmndi:BPMNLabel />",
            ]),
            edits: ["label Start_1_di no bounds"],
        },
        {
            name: "finds flow elements in another order",
            live: PROCESS,
            incoming: edited(
                PROCESS,
                ['    <bpmn:task id="Task_1" name="Task" />\n', ""],
                [
                    '<bpmn:exclusiveGateway id="Gateway_1" />',
                    '<bpmn:exclusiveGateway id="Gateway_1" />\n    <bpmn:task id="Task_1" name="Task" />',
                ],
            ),
            edits: ["list Process_1.flowElements Start_1 Gateway_1 Task_1 Flow_1 Flow_2"],
        },
        {
            name: "finds a move between lanes and lane refs in another order",
            live: POOL,
            incoming: edited(
                POOL,
                [
                    "<bpmn:flowNodeRef>Task_A</bpmn:flowNodeRef>\n        <bpmn:flowNodeRef>Sub_1</bpmn:flowNodeRef>",
                    "<bpmn:flowNodeRef>Sub_1</bpmn:flowNodeRef>",
                ],
                [
                    "<bpmn:flowNodeRef>Task_B</bpmn:flowNodeRef>",
                    "<bpmn:flowNodeRef>Task_B</bpmn:flowNodeRef>\n        <bpmn:flowNodeRef>Task_A</bpmn:flowNodeRef>",
                ],
                ['<dc:Bounds x="100" y="60"', '<dc:Bounds x="250" y="270"'],
            ),
            edits: [
                "list Lane_1.flowNodeRef Sub_1",
                "list Lane_2.flowNodeRef Task_B Task_A",
                "bounds Task_A_di 250,270,100,80",
            ],
        },
        {
            name: "finds a sub-process moved with its content and a lane resized",
            live: POOL,
            incoming: edited(
                POOL,
                ['<dc:Bounds x="300" y="20"', '<dc:Bounds x="320" y="30"'],
                ['<dc:Bounds x="350" y="60"', '<dc:Bounds x="370" y="70"'],
                [
                    '<dc:Bounds x="30" y="200" width="770" height="200"',
                    '<dc:Bounds x="30" y="200" width="770" height="250"',
                ],
                ['name="Inner"', 'name="Inside"'],
            ),
            edits: [
                "name Task_In=Inside",
                "bounds Lane_2_di 30,200,770,250",
                "bounds Sub_1_di 320,30,300,160",
                "bounds Task_In_di 370,70,100,80",
            ],
        },
        {
            name: "finds a shape moved down only",
            live: PROCESS,
            incoming: edited(PROCESS, ['<dc:Bounds x="200" y="78"', '<dc:Bounds x="200" y="98"']),
            edits: ["bounds Task_1_di 200,98,100,80"],
        },
        {
            name: "finds a shape widened only",
            live: PROCESS,
            incoming: edited(PROCESS, ['width="100" height="80"', 'width="140" height="80"']),
            edits: ["bounds Task_1_di 200,78,140,80"],
        },
        {
            name: "finds a waypoint appended",
            live: PROCESS,
            incoming: edited(PROCESS, [
                '<di:waypoint x="350" y="118" />',
                '<di:waypoint x="350" y="118" />\n        <di:waypoint x="360" y="118" />',
            ]),
            edits: ["waypoints Flow_2_di 300,118 350,118 360,118"],
        },
        {
            name: "finds a waypoint moved across only",
            live: PROCESS,
            incoming: edited(PROCESS, [
                '<di:waypoint x="300" y="118" />',
                '<di:waypoint x="310" y="118" />',
            ]),
            edits: ["waypoints Flow_2_di 310,118 350,118"],
        },
        {
            name: "finds a waypoint moved down only",
            live: PROCESS,
            incoming: edited(PROCESS, [
                '<di:waypoint x="300" y="118" />',
                '<di:waypoint x="300" y="128" />',
            ]),
            edits: ["waypoints Flow_2_di 300,128 350,118"],
        },
        {
            name: "finds a label's bounds removed",
            live: PROCESS,
            incoming: edited(PROCESS, [
                '<bpmndi:BPMNLabel>\n          <dc:Bounds x="106" y="143" width="24" height="14" />\n        </bpmndi:BPMNLabel>\n',
                "<bpmndi:BPMNLabel />",
            ]),
            edits: ["label Start_1_di no bounds"],
        },
        {
            name: "finds nothing in an unchanged list of elements without ids",
            live: edited(PROCESS, [
                '<bpmn:task id="Task_1" name="Task" />',
                '<bpmn:task id="Task_1" name="Task">\n      <bpmn:documentation>Checks</bpmn:documentation>\n    </bpmn:task>',
            ]),
            incoming: edited(PROCESS, [
                '<bpmn:task id="Task_1" name="Task" />',
                '<bpmn:task id="Task_1" name="Task">\n      <bpmn:documentation>Checks</bpmn:documentation>\n    </bpmn:task>',
            ]),
            edits: [],
        },
        {
            name: "finds a lane emptied into the other",
            live: POOL,
            incoming: EMPTIED_LANE,
            edits: ["list Lane_1.flowNodeRef ", "list Lane_2.flowNodeRef Task_B Task_A Sub_1"],
        },
        {
            name: "finds an empty lane given its first members",
            live: EMPTIED_LANE,
            incoming: POOL,
            edits: ["list Lane_1.flowNodeRef Task_A Sub_1", "list Lane_2.flowNodeRef Task_B"],
        },
        {
            name: "finds a participant and a lane renamed",
            live: POOL,
            incoming: edited(
                POOL,
                ['name="Pool"', 'name="Company"'],
                ['name="Lower"', 'name="Below"'],
            ),
            edits: ["name Pool_1=Company", "name Lane_2=Below"],
        },
        {
            name: "finds documentation given to a task",
            live: PROCESS,
            incoming: withTask("<bpmn:documentation>Notes</bpmn:documentation>"),
            edits: ["property Task_1.documentation=[bpmn:Documentation{text:Notes}]"],
        },
        {
            name: "finds documentation removed",
            live: withTask("<bpmn:documentation>Notes</bpmn:documentation>"),
            incoming: PROCESS,
            edits: ["property Task_1.documentation=undefined"],
        },
        {
            name: "finds an attribute no package types, and no namespace declared for it",
            live: PROCESS,
            incoming: edited(
                PROCESS,
                ['id="Definitions_1"', 'xmlns:foo="http://foo" id="Definitions_1"'],
                [
                    '<bpmn:task id="Task_1" name="Task" />',
                    '<bpmn:task id="Task_1" name="Task" foo:bar="x" />',
                ],
            ),
            edits: ["property Task_1.foo:bar=x"],
        },
        {
            name: "finds a default flow, as the live flow",
            live: PROCESS,
            incoming: edited(PROCESS, [
                '<bpmn:exclusiveGateway id="Gateway_1" />',
                '<bpmn:exclusiveGateway id="Gateway_1" default="Flow_2" />',
            ]),
            edits: ["property Gateway_1.default=ref Flow_2"],
        },
        {
            name: "finds the property of an event's definition",
            live: withTimer(""),
            incoming: withTimer("<bpmn:timeDuration>PT1H</bpmn:timeDuration>"),
            edits: ["property Timer_1.timeDuration=bpmn:Expression{body:PT1H}"],
        },
        {
            name: "finds an event definition without an id as a copy, and one with an id as the live one",
            live: withStartBody('<bpmn:timerEventDefinition id="Timer_1" />'),
            incoming: withStartBody(
                '<bpmn:timerEventDefinition id="Timer_1" />\n      <bpmn:messageEventDefinition />',
            ),
            edits: [
                "property Start_1.eventDefinitions=[live Timer_1,bpmn:MessageEventDefinition{}]",
            ],
        },
        {
            name: "finds nothing in documentation written again the same",
            live: withTask(
                '<bpmn:documentation textFormat="text/plain">Notes</bpmn:documentation>',
            ),
            incoming: withTask(
                '<bpmn:documentation textFormat="text/plain">Notes</bpmn:documentation>',
            ),
            edits: [],
        },
        {
            name: "finds documentation whose text changed and whose format did not",
            live: withTask(
                '<bpmn:documentation textFormat="text/plain">Notes</bpmn:documentation>',
            ),
            incoming: withTask(
                '<bpmn:documentation textFormat="text/plain">Other</bpmn:documentation>',
            ),
            edits: [
                "property Task_1.documentation=[bpmn:Documentation{text:Other textFormat:text/plain}]",
            ],
        },
        {
            name: "finds a second documentation given",
            live: withTask("<bpmn:documentation>A</bpmn:documentation>"),
            incoming: withTask(
                "<bpmn:documentation>A</bpmn:documentation><bpmn:documentation>B</bpmn:documentation>",
            ),
            edits: [
                "property Task_1.documentation=[bpmn:Documentation{text:A},bpmn:Documentation{text:B}]",
            ],
        },
        {
            name: "finds the second of two documentations changed",
            live: withTask(
                "<bpmn:documentation>A</bpmn:documentation><bpmn:documentation>B</bpmn:documentation>",
            ),
            incoming: withTask(
                "<bpmn:documentation>A</bpmn:documentation><bpmn:documentation>C</bpmn:documentation>",
            ),
            edits: [
                "property Task_1.documentation=[bpmn:Documentation{text:A},bpmn:Documentation{text:C}]",
            ],
        },
        {
            name: "copies the attributes of an element without a key",
            live: PROCESS,
            incoming: edited(
                withTask('<bpmn:documentation foo:lang="en">Notes</bpmn:documentation>'),
                ['id="Definitions_1"', 'xmlns:foo="http://foo" id="Definitions_1"'],
            ),
            edits: ["property Task_1.documentation=[bpmn:Documentation{text:Notes foo:lang:en}]"],
        },
        {
            name: "finds a default flow that names another flow",
            live: edited(PROCESS, [
                '<bpmn:exclusiveGateway id="Gateway_1" />',
                '<bpmn:exclusiveGateway id="Gateway_1" default="Flow_1" />',
            ]),
            incoming: edited(PROCESS, [
                '<bpmn:exclusiveGateway id="Gateway_1" />',
                '<bpmn:exclusiveGateway id="Gateway_1" default="Flow_2" />',
            ]),
            edits: ["property Gateway_1.default=ref Flow_2"],
        },
        {
            name: "finds nothing in a default flow that names the same flow",
            live: edited(PROCESS, [
                '<bpmn:exclusiveGateway id="Gateway_1" />',
                '<bpmn:exclusiveGateway id="Gateway_1" default="Flow_2" />',
            ]),
            incoming: edited(PROCESS, [
                '<bpmn:exclusiveGateway id="Gateway_1" />',
                '<bpmn:exclusiveGateway id="Gateway_1" default="Flow_2" />',
            ]),
            edits: [],
        },
        {
            name: "finds nothing in an attribute of the DI, which the export check compares",
            live: PROCESS,
            incoming: edited(
                PROCESS,
                ['id="Definitions_1"', 'xmlns:foo="http://foo" id="Definitions_1"'],
                [
                    'id="Task_1_di" bpmnElement="Task_1"',
                    'id="Task_1_di" bpmnElement="Task_1" foo:color="red"',
                ],
            ),
            edits: [],
        },
        {
            name: "finds nothing in a diagram's attribute, which the export check compares",
            live: PROCESS,
            incoming: edited(PROCESS, [
                '<bpmndi:BPMNDiagram id="Diagram_1">',
                '<bpmndi:BPMNDiagram id="Diagram_1" resolution="96">',
            ]),
            edits: [],
        },
        {
            name: "finds nothing in an element no package types, which the export check compares",
            live: edited(
                withTask(
                    '<bpmn:extensionElements><foo:thing id="Thing_1" size="1" /></bpmn:extensionElements>',
                ),
                ['id="Definitions_1"', 'xmlns:foo="http://foo" id="Definitions_1"'],
            ),
            incoming: edited(
                withTask(
                    '<bpmn:extensionElements><foo:thing id="Thing_1" size="2" /></bpmn:extensionElements>',
                ),
                ['id="Definitions_1"', 'xmlns:foo="http://foo" id="Definitions_1"'],
            ),
            edits: [],
        },
        {
            name: "finds nothing in a default value written out",
            live: PROCESS,
            incoming: edited(PROCESS, [
                '<bpmn:startEvent id="Start_1" name="Start" />',
                '<bpmn:startEvent id="Start_1" name="Start" isInterrupting="true" />',
            ]),
            edits: [],
        },
    ])("$name", async ({ live, incoming, edits }) => {
        const { change } = await compared(live, incoming);
        expect(describeChange(change)).toEqual(edits);
    });

    it.each<{ name: string; live: string; incoming: string; reason: string }>([
        {
            name: "an element added",
            live: PROCESS,
            incoming: edited(PROCESS, [
                '<bpmn:exclusiveGateway id="Gateway_1" />',
                '<bpmn:exclusiveGateway id="Gateway_1" />\n    <bpmn:endEvent id="End_1" />',
            ]),
            reason: "End_1 is new",
        },
        {
            name: "an element removed",
            live: PROCESS,
            incoming: edited(
                PROCESS,
                [
                    '    <bpmn:sequenceFlow id="Flow_2" sourceRef="Task_1" targetRef="Gateway_1" />\n',
                    "",
                ],
                [
                    '      <bpmndi:BPMNEdge id="Flow_2_di" bpmnElement="Flow_2">\n        <di:waypoint x="300" y="118" />\n        <di:waypoint x="350" y="118" />\n      </bpmndi:BPMNEdge>\n',
                    "",
                ],
            ),
            reason: "Flow_2 is gone",
        },
        {
            name: "a changed type",
            live: PROCESS,
            incoming: edited(PROCESS, [
                '<bpmn:task id="Task_1" name="Task" />',
                '<bpmn:userTask id="Task_1" name="Task" />',
            ]),
            reason: "Task_1 changed its type",
        },
        {
            name: "a move into another container",
            live: POOL,
            incoming: edited(
                POOL,
                ['    <bpmn:task id="Task_B" name="B" />\n', ""],
                [
                    '<bpmn:task id="Task_In" name="Inner" />',
                    '<bpmn:task id="Task_In" name="Inner" />\n      <bpmn:task id="Task_B" name="B" />',
                ],
            ),
            reason: "Task_B moved to another container",
        },
        {
            name: "a DI element that draws another element",
            live: PROCESS,
            incoming: edited(PROCESS, [
                'id="Gateway_1_di" bpmnElement="Gateway_1"',
                'id="Gateway_1_di" bpmnElement="Task_1"',
            ]),
            reason: "Gateway_1_di draws another element",
        },
        {
            name: "a shape without bounds",
            live: PROCESS,
            incoming: edited(PROCESS, ['<dc:Bounds x="350" y="93" width="50" height="50" />', ""]),
            reason: "Gateway_1_di has no bounds",
        },
        {
            name: "an element drawn twice in the live text",
            live: TWICE_DRAWN,
            incoming: PROCESS,
            reason: "bpmndi:BPMNShape@Task_1 is not unique",
        },
        {
            name: "an element drawn twice in the incoming text",
            live: PROCESS,
            incoming: TWICE_DRAWN,
            reason: "bpmndi:BPMNShape@Task_1 is not unique",
        },
        {
            name: "a DI element without an id removed",
            live: PROCESS.replace(' id="Task_1_di"', ""),
            incoming: edited(PROCESS.replace(' id="Task_1_di"', ""), [
                '      <bpmndi:BPMNShape bpmnElement="Task_1">\n        <dc:Bounds x="200" y="78" width="100" height="80" />\n      </bpmndi:BPMNShape>\n',
                "",
            ]),
            reason: "bpmndi:BPMNShape@Task_1 is gone",
        },
        {
            name: "a DI element that drew nothing before",
            live: edited(PROCESS, ['bpmnElement="Gateway_1"', 'bpmnElement="Nowhere"']),
            incoming: PROCESS,
            reason: "Gateway_1_di draws another element",
        },
        {
            name: "a DI element that draws nothing on either side",
            live: edited(PROCESS, ['bpmnElement="Gateway_1"', 'bpmnElement="Nowhere"']),
            incoming: edited(PROCESS, ['bpmnElement="Gateway_1"', 'bpmnElement="Nowhere"']),
            reason: "Gateway_1_di draws another element",
        },
        {
            name: "a plane with a DI element that has neither id nor element",
            live: PROCESS,
            incoming: edited(PROCESS, [
                '<bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">\n',
                '<bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">\n      <bpmndi:BPMNShape>\n        <dc:Bounds x="0" y="0" width="10" height="10" />\n      </bpmndi:BPMNShape>\n',
            ]),
            reason: "Plane_1 lists a DI element the diagram lacks",
        },
        {
            name: "a flow with fewer than two waypoints, which the import computes from its ends",
            live: PROCESS,
            incoming: edited(PROCESS, ['        <di:waypoint x="350" y="118" />\n', ""]),
            reason: "Flow_2_di has fewer than two waypoints",
        },
        {
            name: "a flow given another source",
            live: PROCESS,
            incoming: edited(PROCESS, ['sourceRef="Task_1"', 'sourceRef="Start_1"']),
            reason: "Flow_2.sourceRef changes what the import draws",
        },
        {
            name: "an element no package types",
            live: PROCESS,
            incoming: edited(
                PROCESS,
                ['id="Definitions_1"', 'xmlns:foo="http://foo" id="Definitions_1"'],
                [
                    '<bpmn:task id="Task_1" name="Task" />',
                    '<bpmn:task id="Task_1" name="Task">\n      <bpmn:extensionElements><foo:thing /></bpmn:extensionElements>\n    </bpmn:task>',
                ],
            ),
            reason: "Task_1.extensionElements holds foo:thing, which no package types",
        },
        {
            name: "a property the import reads, after an element added, which says more",
            live: PROCESS,
            incoming: edited(
                PROCESS,
                ['sourceRef="Task_1"', 'sourceRef="Start_1"'],
                [
                    '<bpmn:exclusiveGateway id="Gateway_1" />',
                    '<bpmn:exclusiveGateway id="Gateway_1" />\n    <bpmn:endEvent id="End_1" />',
                ],
            ),
            reason: "End_1 is new",
        },
    ])("leaves $name to the full import", async ({ live, incoming, reason }) => {
        const { change } = await compared(live, incoming);
        expect(describeChange(change)).toEqual([`full: ${reason}`]);
    });

    it("hands over the live elements, the incoming values and every id the change touches", async () => {
        const incoming = edited(
            POOL,
            ['name="A"', 'name="Renamed"'],
            ['<dc:Bounds x="100" y="260"', '<dc:Bounds x="120" y="270"'],
        );
        const { change, liveTree } = await compared(POOL, incoming);
        expect(change.kind).toBe("patch");
        if (change.kind !== "patch") return;
        const process = (liveTree.rootElements as ModdleElement[])[1];
        const taskA = (process.flowElements as ModdleElement[]).find(
            (element) => element.id === "Task_A",
        );
        expect(change.edits[0]).toMatchObject({ kind: "name", element: taskA });
        expect([...change.touchedIds].sort()).toEqual(["Task_A", "Task_B"]);
    });

    it("touches the element whose property changed and the element that holds it", async () => {
        const { change } = await compared(
            withTimer(""),
            withTimer("<bpmn:timeDuration>PT1H</bpmn:timeDuration>"),
        );
        expect(change.kind).toBe("patch");
        if (change.kind !== "patch") return;
        expect([...change.touchedIds].sort()).toEqual(["Start_1", "Timer_1"]);
        expect(change.edits[0]).toMatchObject({
            kind: "property",
            owners: [{ id: "Timer_1" }, { id: "Start_1" }],
        });
    });

    it("finds nothing in a list the live element holds empty and the text leaves out", async () => {
        const liveTree = await parse(PROCESS);
        const process = (liveTree.rootElements as ModdleElement[])[0];
        const task = (process.flowElements as ModdleElement[]).find(
            (element) => element.id === "Task_1",
        )!;
        // moddle creates a collection when it is read through `get`, as the properties panel does.
        expect((task as unknown as { get(name: string): unknown }).get("documentation")).toEqual(
            [],
        );

        expect(describeChange(comparePeerChange(liveTree, await parse(PROCESS)))).toEqual([]);
    });

    it("orders each live plane like the incoming one, by the live DI elements", async () => {
        const incoming = edited(
            PROCESS,
            [
                '      <bpmndi:BPMNShape id="Gateway_1_di" bpmnElement="Gateway_1">\n        <dc:Bounds x="350" y="93" width="50" height="50" />\n      </bpmndi:BPMNShape>\n',
                "",
            ],
            [
                '<bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">\n',
                '<bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">\n      <bpmndi:BPMNShape id="Gateway_1_di" bpmnElement="Gateway_1">\n        <dc:Bounds x="350" y="93" width="50" height="50" />\n      </bpmndi:BPMNShape>\n',
            ],
        );
        const { change, liveTree } = await compared(PROCESS, incoming);
        expect(change.kind).toBe("patch");
        if (change.kind !== "patch") return;
        const livePlane = (liveTree.diagrams as ModdleElement[])[0].plane as ModdleElement;
        expect(change.edits).toEqual([]);
        expect(change.planes).toHaveLength(1);
        expect(change.planes[0].plane).toBe(livePlane);
        expect(change.planes[0].planeElement.map(key)).toEqual([
            "Gateway_1_di",
            "Start_1_di",
            "Task_1_di",
            "Flow_1_di",
            "Flow_2_di",
        ]);
        expect(
            change.planes[0].planeElement.every((di) =>
                (livePlane.planeElement as ModdleElement[]).includes(di),
            ),
        ).toBe(true);
    });

    it("keys a DI element without an id by the element it draws", async () => {
        const live = PROCESS.replace(' id="Task_1_di"', "");
        const incoming = edited(live, ['<dc:Bounds x="200" y="78"', '<dc:Bounds x="220" y="78"']);
        const { change } = await compared(live, incoming);
        expect(describeChange(change)).toEqual(["bounds bpmndi:BPMNShape@Task_1 220,78,100,80"]);
    });
});

describe("patchHolds", () => {
    it.each<{ name: string; exported: string; expected: string; holds: boolean }>([
        {
            name: "the same text",
            exported: "<a>\n  <b />\n</a>",
            expected: "<a>\n  <b />\n</a>",
            holds: true,
        },
        // Both come from our serializer, which writes LF; a CR is part of a value then.
        {
            name: "a CRLF value against an LF one",
            exported: "<a>line one\nline two</a>",
            expected: "<a>line one\r\nline two</a>",
            holds: false,
        },
        {
            name: "a lone CR against LF",
            exported: "<a>\r  <b />\n</a>",
            expected: "<a>\n  <b />\n</a>",
            holds: false,
        },
        {
            name: "another attribute",
            exported: '<a x="1" />',
            expected: '<a x="2" />',
            holds: false,
        },
        { name: "an extra line", exported: "<a>\n</a>", expected: "<a>\n\n</a>", holds: false },
    ])("$name: $holds", ({ exported, expected, holds }) => {
        expect(patchHolds(exported, expected)).toBe(holds);
    });
});

import { describe, expect, it } from "vitest";

import { EditedElement } from "../../../editorSession/domain/documentWrite";
import { bpmnElementsEditedBetween } from "./editedBpmnElements";

// As our modeler exports a model: one element or DI node per line.
const BASE = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" id="Definitions_Order" exporter="Camunda Modeler">
  <bpmn:process id="Process_Order" isExecutable="true">
    <bpmn:task id="Task_Check" name="Check &amp; order">
      <bpmn:extensionElements>
        <camunda:properties>
          <camunda:property name="owner" value="sales" />
        </camunda:properties>
      </bpmn:extensionElements>
      <bpmn:outgoing>Flow_1</bpmn:outgoing>
    </bpmn:task>
    <bpmn:task id="Task_Ship" name="Ship order">
      <bpmn:incoming>Flow_1</bpmn:incoming>
    </bpmn:task>
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Task_Check" targetRef="Task_Ship" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_Order">
    <bpmndi:BPMNPlane id="BPMNPlane_Order" bpmnElement="Process_Order">
      <bpmndi:BPMNShape id="Task_Check_di" bpmnElement="Task_Check">
        <dc:Bounds x="160" y="80" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_Ship_di" bpmnElement="Task_Ship">
        <dc:Bounds x="320" y="80" width="100" height="80" />
        <bpmndi:BPMNLabel>
          <dc:Bounds x="330" y="170" width="80" height="14" />
        </bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1">
        <di:waypoint x="260" y="120" />
        <di:waypoint x="320" y="120" />
      </bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

const CHECK: EditedElement = { elementId: "Task_Check", elementName: "Check & order" };
const SHIP: EditedElement = { elementId: "Task_Ship", elementName: "Ship order" };

function numberedLines(count: number): string {
    return Array.from({ length: count }, (_, index) => `<a id="A${index}" />`).join("\n");
}

describe("bpmnElementsEditedBetween", () => {
    it.each<[string, string, EditedElement[]]>([
        [
            "names a renamed task by the name it had before the edit",
            BASE.replace('name="Ship order"', 'name="Send order"'),
            [SHIP],
        ],
        [
            "names the task whose shape moved",
            BASE.replace('<dc:Bounds x="320" y="80"', '<dc:Bounds x="320" y="240"'),
            [SHIP],
        ],
        [
            "names the task whose label moved",
            BASE.replace('<dc:Bounds x="330" y="170"', '<dc:Bounds x="330" y="200"'),
            [SHIP],
        ],
        [
            "names a flow whose waypoint moved, by its id",
            BASE.replace('<di:waypoint x="320" y="120" />', '<di:waypoint x="320" y="140" />'),
            [{ elementId: "Flow_1" }],
        ],
        [
            "names the owner of a changed extension property",
            BASE.replace('value="sales"', 'value="shipping"'),
            [CHECK],
        ],
        [
            "names an added element from the edited text",
            BASE.replace(
                "  </bpmn:process>",
                '    <bpmn:task id="Task_New" name="Bill order" />\n  </bpmn:process>',
            ),
            [{ elementId: "Task_New", elementName: "Bill order" }],
        ],
        [
            "names a removed element from the text it was made on",
            BASE.replace(
                '    <bpmn:sequenceFlow id="Flow_1" sourceRef="Task_Check" targetRef="Task_Ship" />\n',
                "",
            ),
            [{ elementId: "Flow_1" }],
        ],
        [
            "names each element of one edit once",
            BASE.replace('name="Ship order"', 'name="Send order"').replace(
                '<dc:Bounds x="320" y="80"',
                '<dc:Bounds x="320" y="240"',
            ),
            [SHIP],
        ],
        [
            "names each element of a removal that spans two",
            BASE.replace(
                blockOf(BASE, '    <bpmn:task id="Task_Ship"') +
                    '    <bpmn:sequenceFlow id="Flow_1" sourceRef="Task_Check" targetRef="Task_Ship" />\n',
                "",
            ),
            [SHIP, { elementId: "Flow_1" }],
        ],
        [
            "names each element of an addition that spans two, after an earlier removal",
            BASE.replace('          <camunda:property name="owner" value="sales" />\n', "").replace(
                "  </bpmn:process>",
                '    <bpmn:task id="Task_Bill" name="Bill order" />\n    <bpmn:task id="Task_File" name="File order" />\n  </bpmn:process>',
            ),
            [
                CHECK,
                { elementId: "Task_Bill", elementName: "Bill order" },
                { elementId: "Task_File", elementName: "File order" },
            ],
        ],
        [
            "names nothing for a change of the definitions",
            BASE.replace('exporter="Camunda Modeler"', 'exporter="Miragon"'),
            [],
        ],
        ["names nothing where nothing changed", BASE, []],
    ])("%s", (_case, edited, elements) => {
        expect(bpmnElementsEditedBetween(BASE, edited)).toStrictEqual(elements);
    });

    it.each<[string, string, string, EditedElement[]]>([
        [
            "names nothing for a change inside a child of the definitions without an id",
            '<bpmn:definitions id="Definitions_1">\n  <bpmn:documentation>\n    Orders\n  </bpmn:documentation>\n</bpmn:definitions>',
            '<bpmn:definitions id="Definitions_1">\n  <bpmn:documentation>\n    Shipments\n  </bpmn:documentation>\n</bpmn:definitions>',
            [],
        ],
        [
            "names the changed element after closing tags that close nothing",
            '</bpmn:process>\n</bpmn:definitions>\n<bpmn:task id="Task_A" name="A" />',
            '</bpmn:process>\n</bpmn:definitions>\n<bpmn:task id="Task_A" name="B" />',
            [{ elementId: "Task_A", elementName: "A" }],
        ],
    ])("%s", (_case, base, edited, elements) => {
        expect(bpmnElementsEditedBetween(base, edited)).toStrictEqual(elements);
    });

    it("names nothing past the line diff's bound", () => {
        const base = numberedLines(2000);
        const edited = base.replace(/A(\d+)"/g, (match, index) =>
            Number(index) < 600 ? `B${index}"` : match,
        );

        expect(bpmnElementsEditedBetween(base, edited)).toStrictEqual([]);
    });

    it("reads Windows line breaks on either side", () => {
        const edited = BASE.replace('name="Ship order"', 'name="Send order"').replace(
            /\n/g,
            "\r\n",
        );

        expect(bpmnElementsEditedBetween(BASE, edited)).toStrictEqual([SHIP]);
    });
});

// Start and end event draw a label, so their DI blocks share the same tail lines.
const ORDER = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="Definitions_Order">
  <bpmn:process id="Process_Order" isExecutable="true">
    <bpmn:startEvent id="StartEvent_OrderReceived" name="Order received">
      <bpmn:outgoing>Flow_ToShip</bpmn:outgoing>
    </bpmn:startEvent>
    <bpmn:serviceTask id="Task_ShipOrder" name="Ship order">
      <bpmn:incoming>Flow_ToShip</bpmn:incoming>
      <bpmn:outgoing>Flow_ToEnd</bpmn:outgoing>
    </bpmn:serviceTask>
    <bpmn:endEvent id="EndEvent_OrderShipped" name="Order shipped">
      <bpmn:incoming>Flow_ToEnd</bpmn:incoming>
    </bpmn:endEvent>
    <bpmn:sequenceFlow id="Flow_ToShip" sourceRef="StartEvent_OrderReceived" targetRef="Task_ShipOrder" />
    <bpmn:sequenceFlow id="Flow_ToEnd" sourceRef="Task_ShipOrder" targetRef="EndEvent_OrderShipped" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_Order">
    <bpmndi:BPMNPlane id="BPMNPlane_Order" bpmnElement="Process_Order">
      <bpmndi:BPMNShape id="StartEvent_OrderReceived_di" bpmnElement="StartEvent_OrderReceived">
        <dc:Bounds x="152" y="182" width="36" height="36" />
        <bpmndi:BPMNLabel>
          <dc:Bounds x="134" y="225" width="73" height="14" />
        </bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_ShipOrder_di" bpmnElement="Task_ShipOrder">
        <dc:Bounds x="240" y="160" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="EndEvent_OrderShipped_di" bpmnElement="EndEvent_OrderShipped">
        <dc:Bounds x="402" y="182" width="36" height="36" />
        <bpmndi:BPMNLabel>
          <dc:Bounds x="386" y="225" width="69" height="14" />
        </bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Flow_ToShip_di" bpmnElement="Flow_ToShip">
        <di:waypoint x="188" y="200" />
        <di:waypoint x="240" y="200" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_ToEnd_di" bpmnElement="Flow_ToEnd">
        <di:waypoint x="340" y="200" />
        <di:waypoint x="402" y="200" />
      </bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

const SHIP_ORDER: EditedElement = { elementId: "Task_ShipOrder", elementName: "Ship order" };

function blockOf(text: string, opening: string): string {
    const start = text.indexOf(opening);
    const tag = /<([\w:]+)/.exec(opening)![1];
    const closing = `</${tag}>\n`;
    return text.slice(start, text.indexOf(closing, start) + closing.length);
}

function moveBlock(text: string, opening: string, before: string): string {
    const block = blockOf(text, opening);
    const without = text.replace(block, "");
    const at = without.indexOf(before);
    return without.slice(0, at) + block + without.slice(at);
}

const START_SHAPE = '      <bpmndi:BPMNShape id="StartEvent_OrderReceived_di"';
const startShapeAfterShapes = (text: string) =>
    moveBlock(text, START_SHAPE, '      <bpmndi:BPMNEdge id="Flow_ToShip_di"');
const startShapeAtPlaneEnd = (text: string) =>
    moveBlock(text, START_SHAPE, "    </bpmndi:BPMNPlane>");
const renameShipOrder = (text: string) => text.replace('name="Ship order"', 'name="Peer 0"');

// A sub-process drawn without DI: only the semantic nesting matters here.
const NESTED = `<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="Definitions_Nested">
  <bpmn:process id="Process_Nested">
    <bpmn:subProcess id="Sub_Pack" name="Pack">
      <bpmn:task id="Task_Wrap" name="Wrap" />
      <bpmn:task id="Task_Label" name="Label" />
    </bpmn:subProcess>
    <bpmn:task id="Task_Weigh" name="Weigh" />
  </bpmn:process>
</bpmn:definitions>
`;

type ChildTask = (id: string) => string;

const oneLineTask: ChildTask = (id) => `      <bpmn:task id="${id}" />`;
const multiLineTask: ChildTask = (id) =>
    `      <bpmn:task id="${id}">\n        <bpmn:incoming>Flow_${id}</bpmn:incoming>\n      </bpmn:task>`;

/** A process of sub-processes, each given as its id followed by its child tasks' ids. */
function subProcesses(task: ChildTask, ...subs: (readonly [string, ...string[]])[]): string {
    const body = subs
        .map(([id, ...children]) =>
            [
                `    <bpmn:subProcess id="${id}">`,
                ...children.map(task),
                "    </bpmn:subProcess>",
            ].join("\n"),
        )
        .join("\n");
    return `<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="Definitions_Siblings">
  <bpmn:process id="Process_Siblings">
${body}
  </bpmn:process>
</bpmn:definitions>
`;
}

// A collapsed sub-process: its shape in the process's diagram, its plane in a diagram of its own.
const COLLAPSED = `<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" id="Definitions_Collapsed">
  <bpmn:process id="Process_Collapsed">
    <bpmn:subProcess id="Sub_Pack" name="Pack">
      <bpmn:task id="Task_Wrap" name="Wrap" />
    </bpmn:subProcess>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_Process">
    <bpmndi:BPMNPlane id="BPMNPlane_Process" bpmnElement="Process_Collapsed">
      <bpmndi:BPMNShape id="Sub_Pack_di" bpmnElement="Sub_Pack" isExpanded="false">
        <dc:Bounds x="160" y="80" width="100" height="80" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
  <bpmndi:BPMNDiagram id="BPMNDiagram_Pack">
    <bpmndi:BPMNPlane id="BPMNPlane_Pack" bpmnElement="Sub_Pack">
      <bpmndi:BPMNShape id="Task_Wrap_di" bpmnElement="Task_Wrap">
        <dc:Bounds x="160" y="80" width="100" height="80" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

describe("bpmnElementsEditedBetween with blocks that only moved", () => {
    it.each<[string, string, string, EditedElement[]]>([
        [
            "names only the renamed task when the base draws the start event after the other shapes",
            startShapeAfterShapes(ORDER),
            renameShipOrder(ORDER),
            [SHIP_ORDER],
        ],
        [
            "names only the renamed task when the edit draws the start event after the other shapes",
            ORDER,
            startShapeAfterShapes(renameShipOrder(ORDER)),
            [SHIP_ORDER],
        ],
        [
            "names only the renamed task when the base draws the start event at the plane's end",
            startShapeAtPlaneEnd(ORDER),
            renameShipOrder(ORDER),
            [SHIP_ORDER],
        ],
        ["names nothing when a DI block only moved", ORDER, startShapeAfterShapes(ORDER), []],
        [
            "names the start event whose DI block moved and changed",
            ORDER,
            startShapeAfterShapes(ORDER.replace('x="152" y="182"', 'x="152" y="300"')),
            [{ elementId: "StartEvent_OrderReceived", elementName: "Order received" }],
        ],
        [
            "names a flow whose waypoints swapped",
            ORDER,
            ORDER.replace(
                '<di:waypoint x="188" y="200" />\n        <di:waypoint x="240" y="200" />',
                '<di:waypoint x="240" y="200" />\n        <di:waypoint x="188" y="200" />',
            ),
            [{ elementId: "Flow_ToShip" }],
        ],
        [
            "names nothing when a semantic block only moved",
            ORDER,
            moveBlock(
                ORDER,
                '    <bpmn:endEvent id="EndEvent_OrderShipped"',
                '    <bpmn:serviceTask id="Task_ShipOrder"',
            ),
            [],
        ],
        [
            "names neither a sub-process nor its children when the children only swapped",
            NESTED,
            NESTED.replace(
                '      <bpmn:task id="Task_Wrap" name="Wrap" />\n      <bpmn:task id="Task_Label" name="Label" />',
                '      <bpmn:task id="Task_Label" name="Label" />\n      <bpmn:task id="Task_Wrap" name="Wrap" />',
            ),
            [],
        ],
        [
            "names nothing when the diagrams of a collapsed sub-process swapped",
            COLLAPSED,
            moveBlock(
                COLLAPSED,
                '  <bpmndi:BPMNDiagram id="BPMNDiagram_Pack"',
                '  <bpmndi:BPMNDiagram id="BPMNDiagram_Process"',
            ),
            [],
        ],
        [
            "names a task moved into a sub-process, not the sub-process",
            NESTED,
            NESTED.replace('    <bpmn:task id="Task_Weigh" name="Weigh" />\n', "").replace(
                "    </bpmn:subProcess>",
                '      <bpmn:task id="Task_Weigh" name="Weigh" />\n    </bpmn:subProcess>',
            ),
            [{ elementId: "Task_Weigh", elementName: "Weigh" }],
        ],
    ])("%s", (_case, base, edited, elements) => {
        expect(bpmnElementsEditedBetween(base, edited)).toStrictEqual(elements);
    });

    it.each([
        ["several lines", multiLineTask],
        ["one line", oneLineTask],
    ])("names no sub-process that moved while its children of %s swapped", (_lines, task) => {
        const base = subProcesses(
            task,
            ["Sub_Pick", "Task_Find", "Task_Take"],
            ["Sub_Pack", "Task_Wrap", "Task_Label"],
        );
        const edited = subProcesses(
            task,
            ["Sub_Pack", "Task_Wrap", "Task_Label"],
            ["Sub_Pick", "Task_Take", "Task_Find"],
        );

        expect(bpmnElementsEditedBetween(base, edited)).toStrictEqual([]);
    });

    it("names a removed child, not its sub-process that moved", () => {
        const base = subProcesses(
            oneLineTask,
            ["Sub_Pick", "Task_Find", "Task_Take"],
            ["Sub_Pack", "Task_Wrap", "Task_Label"],
        );
        const edited = subProcesses(
            oneLineTask,
            ["Sub_Pack", "Task_Wrap", "Task_Label"],
            ["Sub_Pick", "Task_Find"],
        );

        expect(bpmnElementsEditedBetween(base, edited)).toStrictEqual([{ elementId: "Task_Take" }]);
    });
});

// Children with an id of their own that no DI node draws: an event definition, a form field, a data association.
const DETAILS = `<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" id="Definitions_Details">
  <bpmn:process id="Process_Details">
    <bpmn:startEvent id="StartEvent_OrderReceived" name="Order received">
      <bpmn:messageEventDefinition id="MessageEventDefinition_1" messageRef="Message_Order" />
    </bpmn:startEvent>
    <bpmn:intermediateCatchEvent id="Event_WaitForPayment" name="Wait for payment">
      <bpmn:timerEventDefinition id="TimerEventDefinition_0abc12">
        <bpmn:timeDuration xsi:type="bpmn:tFormalExpression">PT1H</bpmn:timeDuration>
      </bpmn:timerEventDefinition>
    </bpmn:intermediateCatchEvent>
    <bpmn:userTask id="Task_ApproveOrder" name="Approve order">
      <bpmn:extensionElements>
        <camunda:formData>
          <camunda:formField id="amount" label="Amount" type="long" />
        </camunda:formData>
      </bpmn:extensionElements>
      <bpmn:property id="Property_1" name="__targetRef_placeholder" />
      <bpmn:dataInputAssociation id="DataInputAssociation_1">
        <bpmn:sourceRef>DataObjectReference_Order</bpmn:sourceRef>
        <bpmn:targetRef>Property_1</bpmn:targetRef>
      </bpmn:dataInputAssociation>
    </bpmn:userTask>
    <bpmn:dataObjectReference id="DataObjectReference_Order" name="Order" dataObjectRef="DataObject_Order" />
    <bpmn:dataObject id="DataObject_Order" />
  </bpmn:process>
  <bpmn:message id="Message_Order" name="Order" />
  <bpmndi:BPMNDiagram id="BPMNDiagram_Details">
    <bpmndi:BPMNPlane id="BPMNPlane_Details" bpmnElement="Process_Details">
      <bpmndi:BPMNShape id="StartEvent_OrderReceived_di" bpmnElement="StartEvent_OrderReceived">
        <dc:Bounds x="152" y="182" width="36" height="36" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Event_WaitForPayment_di" bpmnElement="Event_WaitForPayment">
        <dc:Bounds x="252" y="182" width="36" height="36" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_ApproveOrder_di" bpmnElement="Task_ApproveOrder">
        <dc:Bounds x="340" y="160" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="DataObjectReference_Order_di" bpmnElement="DataObjectReference_Order">
        <dc:Bounds x="372" y="40" width="36" height="50" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

describe("bpmnElementsEditedBetween with children no DI node draws", () => {
    it.each<[string, string, EditedElement[]]>([
        [
            "names the event whose timer changed",
            DETAILS.replace(">PT1H<", ">PT2H<"),
            [{ elementId: "Event_WaitForPayment", elementName: "Wait for payment" }],
        ],
        [
            "names the task whose form field changed",
            DETAILS.replace('label="Amount"', 'label="Total"'),
            [{ elementId: "Task_ApproveOrder", elementName: "Approve order" }],
        ],
        [
            "names the event whose message changed",
            DETAILS.replace('messageRef="Message_Order" ', ""),
            [{ elementId: "StartEvent_OrderReceived", elementName: "Order received" }],
        ],
        [
            "names the task whose data input association was removed, once",
            DETAILS.replace(
                '      <bpmn:property id="Property_1" name="__targetRef_placeholder" />\n' +
                    blockOf(
                        DETAILS,
                        '      <bpmn:dataInputAssociation id="DataInputAssociation_1"',
                    ),
                "",
            ),
            [{ elementId: "Task_ApproveOrder", elementName: "Approve order" }],
        ],
        [
            "names a child of the definitions no DI node draws by its own id",
            DETAILS.replace(
                '<bpmn:message id="Message_Order" name="Order" />',
                '<bpmn:message id="Message_Order" name="Payment" />',
            ),
            [{ elementId: "Message_Order", elementName: "Order" }],
        ],
        [
            "names a child of the process no shape draws by its own id, not the process",
            DETAILS.replace(
                '<bpmn:dataObject id="DataObject_Order" />',
                '<bpmn:dataObject id="DataObject_Order" isCollection="true" />',
            ),
            [{ elementId: "DataObject_Order" }],
        ],
    ])("%s", (_case, edited, elements) => {
        expect(bpmnElementsEditedBetween(DETAILS, edited)).toStrictEqual(elements);
    });
});

describe("the name of an edited element", () => {
    it("is read from its element, not from a comment that holds a line like it", () => {
        const commented = BASE.replace(
            '    <bpmn:task id="Task_Ship" name="Ship order">',
            '    <!-- was <bpmn:task id="Task_Ship" name="Old name"> -->\n    <bpmn:task id="Task_Ship" name="Ship order">',
        );
        const edited = commented.replace('x="320" y="80"', 'x="340" y="80"');

        expect(bpmnElementsEditedBetween(commented, edited)).toEqual([
            { elementId: "Task_Ship", elementName: "Ship order" },
        ]);
    });
});

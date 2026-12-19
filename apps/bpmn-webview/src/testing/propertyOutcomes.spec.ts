import { describe, expect, it } from "vitest";

import {
    bothChangedVerdicts,
    emptyPropertyTally,
    propertyOutcomes,
    tallyProperties,
} from "./propertyOutcomes";

const NS = `xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:camunda="http://camunda.org/schema/1.0/bpmn"`;

interface Parts {
    readonly startName?: string;
    readonly taskAttributes?: string;
    readonly taskChildren?: readonly string[];
    readonly appended?: boolean;
    readonly startBounds?: string;
    readonly startLabel?: string;
    readonly taskBounds?: string;
    readonly flowWaypoints?: readonly string[];
    readonly flowLabel?: string;
    readonly flowName?: string;
}

const START_BOUNDS = 'x="152" y="182" width="36" height="36"';
const START_LABEL = 'x="134" y="225" width="73" height="14"';
const TASK_BOUNDS = 'x="240" y="160" width="100" height="80"';
const WAYPOINTS = ['<di:waypoint x="188" y="200" />', '<di:waypoint x="240" y="200" />'];

function model(parts: Parts = {}): string {
    const outgoing = parts.appended ? ["    <bpmn:outgoing>Flow_2</bpmn:outgoing>"] : [];
    return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        `<bpmn:definitions ${NS} id="Definitions_1">`,
        '  <bpmn:process id="Process_1">',
        `    <bpmn:startEvent id="Start_1" name="${parts.startName ?? "Start"}">`,
        "      <bpmn:outgoing>Flow_1</bpmn:outgoing>",
        "    </bpmn:startEvent>",
        `    <bpmn:task id="Task_1" name="Check"${parts.taskAttributes ?? ""}>`,
        ...(parts.taskChildren ?? []).map((line) => `      ${line}`),
        "      <bpmn:incoming>Flow_1</bpmn:incoming>",
        ...outgoing,
        "    </bpmn:task>",
        `    <bpmn:sequenceFlow id="Flow_1"${parts.flowName ? ` name="${parts.flowName}"` : ""} sourceRef="Start_1" targetRef="Task_1" />`,
        ...(parts.appended
            ? [
                  '    <bpmn:task id="Task_2">',
                  "      <bpmn:incoming>Flow_2</bpmn:incoming>",
                  "    </bpmn:task>",
                  '    <bpmn:sequenceFlow id="Flow_2" sourceRef="Task_1" targetRef="Task_2" />',
              ]
            : []),
        "  </bpmn:process>",
        '  <bpmndi:BPMNDiagram id="Diagram_1">',
        '    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">',
        '      <bpmndi:BPMNShape id="Start_1_di" bpmnElement="Start_1">',
        `        <dc:Bounds ${parts.startBounds ?? START_BOUNDS} />`,
        "        <bpmndi:BPMNLabel>",
        `          <dc:Bounds ${parts.startLabel ?? START_LABEL} />`,
        "        </bpmndi:BPMNLabel>",
        "      </bpmndi:BPMNShape>",
        '      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1">',
        `        <dc:Bounds ${parts.taskBounds ?? TASK_BOUNDS} />`,
        "      </bpmndi:BPMNShape>",
        '      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1">',
        ...(parts.flowWaypoints ?? WAYPOINTS).map((line) => `        ${line}`),
        ...(parts.flowLabel
            ? [
                  "        <bpmndi:BPMNLabel>",
                  `          <dc:Bounds ${parts.flowLabel} />`,
                  "        </bpmndi:BPMNLabel>",
              ]
            : []),
        "      </bpmndi:BPMNEdge>",
        ...(parts.appended
            ? [
                  '      <bpmndi:BPMNShape id="Task_2_di" bpmnElement="Task_2">',
                  '        <dc:Bounds x="400" y="160" width="100" height="80" />',
                  "      </bpmndi:BPMNShape>",
                  '      <bpmndi:BPMNEdge id="Flow_2_di" bpmnElement="Flow_2">',
                  '        <di:waypoint x="340" y="200" />',
                  '        <di:waypoint x="400" y="200" />',
                  "      </bpmndi:BPMNEdge>",
              ]
            : []),
        "    </bpmndi:BPMNPlane>",
        "  </bpmndi:BPMNDiagram>",
        "</bpmn:definitions>",
        "",
    ].join("\n");
}

const BASE = model();
const PRIORITY = ' camunda:jobPriority="[P]"';
const MOVED_DOWN = 'x="152" y="262" width="36" height="36"';
const LABEL_MOVED_DOWN = 'x="134" y="305" width="73" height="14"';

function entries(list: string, tag: string, items: readonly string[]): string[] {
    return [
        "<bpmn:extensionElements>",
        `  <${list}>`,
        ...items.map((item) => `    <${tag} ${item} />`),
        `  </${list}>`,
        "</bpmn:extensionElements>",
    ];
}

const properties = (items: readonly string[]) =>
    entries("camunda:properties", "camunda:property", items);

describe("propertyOutcomes", () => {
    it("keeps both where one side renames an event and the other sets an attribute of a task", () => {
        const local = model({ startName: "Go" });
        const peer = model({ taskAttributes: PRIORITY });
        const merged = model({ startName: "Go", taskAttributes: PRIORITY });

        expect(propertyOutcomes(BASE, local, peer, merged)).toEqual({
            changed: ["Start_1.name", "Task_1.camunda:jobPriority"],
            lost: [],
            clash: [],
        });
    });

    it("names our attribute lost where the merge takes the peer's whole element", () => {
        const local = model({ taskAttributes: ' camunda:asyncBefore="true"' });
        const peer = model({ taskAttributes: PRIORITY });

        expect(propertyOutcomes(BASE, local, peer, peer)?.lost).toEqual([
            "local:Task_1.camunda:asyncBefore",
        ]);
    });

    it.each([
        ["peer", model({ startName: "Theirs" })],
        ["local", model({ startName: "Ours" })],
        ["neither", model({ startName: "Ours Theirs" })],
    ] as const)("names %s the winner of a name both changed", (winner, merged) => {
        const local = model({ startName: "Ours" });
        const peer = model({ startName: "Theirs" });

        expect(propertyOutcomes(BASE, local, peer, merged)?.clash).toEqual([
            { id: "Start_1", property: "name", winner },
        ]);
    });

    it("reports a shape's bounds under the model element it shows", () => {
        const local = model({ startBounds: MOVED_DOWN, startLabel: LABEL_MOVED_DOWN });
        const peer = model({ startName: "Theirs" });

        expect(propertyOutcomes(BASE, local, peer, peer)?.lost).toEqual([
            "local:Start_1.di.Bounds",
        ]);
    });

    it("leaves a label that followed a rename and a move to the check against the play", () => {
        const local = model({
            startName: "Ours",
            startLabel: 'x="130" y="225" width="80" height="14"',
        });
        const peer = model({ startBounds: MOVED_DOWN, startLabel: LABEL_MOVED_DOWN });
        const merged = model({
            startName: "Ours",
            startBounds: MOVED_DOWN,
            startLabel: 'x="120" y="305" width="80" height="14"',
        });

        const outcomes = propertyOutcomes(BASE, local, peer, merged);
        expect(outcomes?.lost).toEqual([]);
        expect(outcomes?.clash).toEqual([]);
    });

    it("judges a label moved on its own by its offset from its shape, within 2 px", () => {
        const local = model({ startLabel: 'x="159" y="225" width="73" height="14"' });
        const peer = model({ startBounds: MOVED_DOWN, startLabel: LABEL_MOVED_DOWN });
        const both = model({
            startBounds: MOVED_DOWN,
            startLabel: 'x="160" y="306" width="73" height="14"',
        });

        expect(propertyOutcomes(BASE, local, peer, both)?.lost).toEqual([]);
        expect(propertyOutcomes(BASE, local, peer, peer)?.lost).toEqual(["local:Start_1.di.label"]);
    });

    it("leaves every label to the play where one is given", () => {
        const local = model({ startLabel: 'x="159" y="225" width="73" height="14"' });
        const peer = model({ startBounds: MOVED_DOWN, startLabel: LABEL_MOVED_DOWN });

        expect(propertyOutcomes(BASE, local, peer, peer, peer)?.lost).toEqual([]);
    });

    it("names the winner of a label both moved on its own", () => {
        const local = model({ startLabel: 'x="159" y="225" width="73" height="14"' });
        const peer = model({ startLabel: 'x="109" y="225" width="73" height="14"' });

        expect(propertyOutcomes(BASE, local, peer, peer)?.clash).toEqual([
            { id: "Start_1", property: "di.label", winner: "peer" },
        ]);
    });

    it("compares bend points as one list in order", () => {
        const bent = [WAYPOINTS[0], '<di:waypoint x="214" y="230" />', WAYPOINTS[1]];
        const local = model({ flowWaypoints: bent });
        const peer = model({
            flowName: "yes",
            flowLabel: 'x="205" y="182" width="18" height="14"',
        });
        const both = model({
            flowWaypoints: bent,
            flowName: "yes",
            flowLabel: 'x="205" y="182" width="18" height="14"',
        });

        expect(propertyOutcomes(BASE, local, peer, both)?.lost).toEqual([]);
        expect(propertyOutcomes(BASE, local, peer, peer)?.lost).toEqual([
            "local:Flow_1.di.waypoint[]",
        ]);
    });

    describe("a route both sides re-drew", () => {
        const local = model({
            startBounds: MOVED_DOWN,
            startLabel: LABEL_MOVED_DOWN,
            flowWaypoints: ['<di:waypoint x="188" y="280" />', '<di:waypoint x="240" y="200" />'],
        });
        const peer = model({
            taskBounds: 'x="240" y="240" width="100" height="80"',
            flowWaypoints: ['<di:waypoint x="188" y="200" />', '<di:waypoint x="240" y="280" />'],
        });
        const derived = model({
            startBounds: MOVED_DOWN,
            startLabel: LABEL_MOVED_DOWN,
            taskBounds: 'x="240" y="240" width="100" height="80"',
            flowWaypoints: ['<di:waypoint x="188" y="280" />', '<di:waypoint x="240" y="280" />'],
        });

        it("is kept where it is the route the play lays", () => {
            const outcomes = propertyOutcomes(BASE, local, peer, derived, derived);

            expect(outcomes?.clash).toEqual([]);
            expect(outcomes?.lost).toEqual([]);
        });

        it("is mixed where no play holds it", () => {
            expect(propertyOutcomes(BASE, local, peer, derived)?.clash).toEqual([
                { id: "Flow_1", property: "di.waypoint[]", winner: "neither" },
            ]);
        });

        it("is mixed where the play lays another", () => {
            const played = derived.replace('x="240" y="280"', 'x="240" y="290"');

            expect(propertyOutcomes(BASE, local, peer, derived, played)?.clash).toEqual([
                { id: "Flow_1", property: "di.waypoint[]", winner: "neither" },
            ]);
        });
    });

    it("keys list items by name, so each side's added property counts on its own", () => {
        const base = model({ taskChildren: properties(['name="a" value="1"']) });
        const local = model({
            taskChildren: properties(['name="a" value="1"', 'name="L" value="1"']),
        });
        const peer = model({
            taskChildren: properties(['name="a" value="1"', 'name="P" value="1"']),
        });
        const both = model({
            taskChildren: properties([
                'name="a" value="1"',
                'name="L" value="1"',
                'name="P" value="1"',
            ]),
        });

        expect(propertyOutcomes(base, local, peer, both)?.lost).toEqual([]);
        expect(propertyOutcomes(base, local, peer, local)?.lost).toEqual([
            "peer:Task_1.extensionElements.camunda:properties.camunda:property[P]",
        ]);
    });

    it("finds our value written into the entry the peer put in its place", () => {
        const list = (first: string) => properties([first, 'name="c" value="1"']);
        const base = model({ taskChildren: list('name="a" value="1"') });
        const local = model({ taskChildren: list('name="a" value="2"') });
        const peer = model({ taskChildren: list('name="b" value="1"') });
        const merged = model({ taskChildren: list('name="b" value="2"') });

        expect(propertyOutcomes(base, local, peer, merged)).toMatchObject({
            lost: ["peer:Task_1.extensionElements.camunda:properties.camunda:property[b]"],
            clash: [
                {
                    id: "Task_1",
                    property: "extensionElements.camunda:properties.camunda:property[a]",
                    winner: "peer",
                },
            ],
        });
    });

    it("calls a list's only entry mixed where it holds our value under the peer's name", () => {
        const base = model({ taskChildren: properties(['name="a" value="1"']) });
        const local = model({ taskChildren: properties(['name="a" value="2"']) });
        const peer = model({ taskChildren: properties(['name="b" value="1"']) });
        const merged = model({ taskChildren: properties(['name="b" value="2"']) });

        expect(propertyOutcomes(base, local, peer, merged)?.clash).toEqual([
            {
                id: "Task_1",
                property: "extensionElements.camunda:properties.camunda:property",
                winner: "neither",
            },
        ]);
    });

    it.each(["key", "target", "source"])("keys entries without a name by their %s", (attribute) => {
        const items = (values: readonly string[]) =>
            entries(
                "camunda:list",
                "camunda:entry",
                values.map((value, at) => `${attribute}="k${at}" value="${value}"`),
            );
        const base = model({ taskChildren: items(["1", "1"]) });
        const local = model({ taskChildren: items(["2", "1"]) });
        const peer = model({ taskChildren: items(["1", "3"]) });

        expect(
            propertyOutcomes(base, local, peer, model({ taskChildren: items(["2", "3"]) }))?.lost,
        ).toEqual([]);
        expect(propertyOutcomes(base, local, peer, peer)?.lost).toEqual([
            "local:Task_1.extensionElements.camunda:list.camunda:entry[k0]",
        ]);
    });

    it.each([
        ["an implementation", ' camunda:class="org.Check"', ' camunda:expression="${check}"'],
        ["a form", ' camunda:formKey="embedded:a"', ' camunda:formRef="b"'],
        ["a callee", ' calledElement="a"', ' camunda:caseRef="b"'],
        [
            "a callee and its pinned version",
            ' calledElement="a"',
            ' camunda:calledElementBinding="version" camunda:calledElementVersion="3"',
        ],
        [
            "a case and its pinned version",
            ' camunda:caseRef="c"',
            ' camunda:caseBinding="version" camunda:caseVersion="2" camunda:caseTenantId="t"',
        ],
        [
            "a decision and how its result maps",
            ' camunda:decisionRef="d" camunda:decisionRefVersionTag="v1"',
            ' camunda:mapDecisionResult="singleEntry" camunda:resultVariable="r"',
        ],
        [
            "a class and a tenant of a decision",
            ' camunda:class="org.Check"',
            ' camunda:decisionRefBinding="version" camunda:decisionRefVersion="2" camunda:decisionRefTenantId="t"',
        ],
        [
            "a linked form and its pinned version",
            ' camunda:formRef="f"',
            ' camunda:formRefBinding="version" camunda:formRefVersion="4"',
        ],
    ])("counts the attributes of %s as one property", (_kind, ours, theirs) => {
        const local = model({ taskAttributes: ours });
        const peer = model({ taskAttributes: theirs });
        const both = model({ taskAttributes: `${ours}${theirs}` });

        expect(propertyOutcomes(BASE, local, peer, both)?.clash).toEqual([
            { id: "Task_1", property: expect.any(String), winner: "neither" },
        ]);
        expect(propertyOutcomes(BASE, local, peer, peer)?.clash).toEqual([
            { id: "Task_1", property: expect.any(String), winner: "peer" },
        ]);
    });

    it("counts a documentation child as one property", () => {
        const local = model({ taskChildren: ["<bpmn:documentation>[L]</bpmn:documentation>"] });
        const peer = model({ taskChildren: ["<bpmn:documentation>[P]</bpmn:documentation>"] });

        expect(propertyOutcomes(BASE, local, peer, peer)?.clash).toEqual([
            { id: "Task_1", property: "documentation", winner: "peer" },
        ]);
    });

    it("names neither side the winner where the merge holds both sides' documentation", () => {
        const local = model({ taskChildren: ["<bpmn:documentation>[L]</bpmn:documentation>"] });
        const peer = model({ taskChildren: ["<bpmn:documentation>[P]</bpmn:documentation>"] });
        const doubled = model({
            taskChildren: [
                "<bpmn:documentation>[L]</bpmn:documentation>",
                "<bpmn:documentation>[P]</bpmn:documentation>",
            ],
        });

        expect(propertyOutcomes(BASE, local, peer, doubled)?.clash).toEqual([
            { id: "Task_1", property: "documentation", winner: "neither" },
        ]);
    });

    it("names the elements and references a merge left out of a peer's append", () => {
        const local = model({ startName: "Ours" });
        const peer = model({ appended: true });

        expect(
            propertyOutcomes(BASE, local, peer, model({ startName: "Ours", appended: true }))?.lost,
        ).toEqual([]);
        expect(propertyOutcomes(BASE, local, peer, local)?.lost).toEqual([
            "peer:Flow_2.di.exists",
            "peer:Flow_2.exists",
            "peer:Process_1.child{Flow_2}",
            "peer:Process_1.child{Task_2}",
            "peer:Process_1.di.child{Flow_2_di}",
            "peer:Process_1.di.child{Task_2_di}",
            "peer:Task_1.outgoing",
            "peer:Task_2.di.exists",
            "peer:Task_2.exists",
        ]);
    });

    it("answers undefined for a text that does not parse", () => {
        expect(propertyOutcomes(BASE, BASE, BASE, "<bpmn:definitions")).toBeUndefined();
    });
});

describe("bothChangedVerdicts", () => {
    const sides = {
        base: BASE,
        ours: model({ startName: "Ours" }),
        theirs: model({ taskAttributes: PRIORITY }),
    };

    it("judges only the elements both sides changed", () => {
        const sameTask = {
            base: BASE,
            ours: model({ taskAttributes: ' camunda:asyncBefore="true"', startName: "Ours" }),
            theirs: model({ taskAttributes: PRIORITY }),
        };
        const merged = model({
            taskAttributes: `${PRIORITY} camunda:asyncBefore="true"`,
            startName: "Ours",
        });

        expect(bothChangedVerdicts(sameTask, merged)).toEqual(
            new Map([
                ["Task_1.camunda:asyncBefore", "kept"],
                ["Task_1.camunda:jobPriority", "kept"],
            ]),
        );
        expect(
            bothChangedVerdicts(sides, model({ startName: "Ours", taskAttributes: PRIORITY }))
                ?.size,
        ).toBe(0);
    });

    it("calls our change refused and the peer's kept where the merge was refused", () => {
        const sameTask = {
            base: BASE,
            ours: model({ taskAttributes: ' camunda:asyncBefore="true"' }),
            theirs: model({ taskAttributes: PRIORITY }),
        };

        expect(bothChangedVerdicts(sameTask, undefined)).toEqual(
            new Map([
                ["Task_1.camunda:asyncBefore", "refused"],
                ["Task_1.camunda:jobPriority", "kept"],
            ]),
        );
    });

    it("calls a property both changed differently the peer's win where the merge was refused", () => {
        const renames = {
            base: BASE,
            ours: model({ startName: "Ours" }),
            theirs: model({ startName: "Theirs" }),
        };

        expect(bothChangedVerdicts(renames, undefined)).toEqual(
            new Map([["Start_1.name", "peerWins"]]),
        );
    });

    it.each([
        ["lost", model({ taskAttributes: PRIORITY })],
        ["mixed", model({ taskAttributes: ' camunda:jobPriority="[L] [P]"' })],
    ])("calls a written change %s", (verdict, merged) => {
        const both = {
            base: BASE,
            ours: model({ taskAttributes: ' camunda:jobPriority="[L]"' }),
            theirs: model({ taskAttributes: PRIORITY }),
        };
        const oneEach = {
            base: BASE,
            ours: model({ taskAttributes: ' camunda:asyncBefore="true"' }),
            theirs: model({ taskAttributes: PRIORITY }),
        };

        expect(bothChangedVerdicts(both, merged)?.get("Task_1.camunda:jobPriority")).toBe(verdict);
        if (verdict === "lost") {
            expect(bothChangedVerdicts(oneEach, merged)?.get("Task_1.camunda:asyncBefore")).toBe(
                "lost",
            );
        }
    });

    it("answers undefined for a merge that does not parse", () => {
        expect(bothChangedVerdicts(sides, "<bpmn:definitions")).toBeUndefined();
    });
});

describe("tallyProperties", () => {
    it("counts each verdict and the merges that had any", () => {
        const tally = emptyPropertyTally();
        tallyProperties(
            tally,
            new Map([
                ["Task_1.name", "kept"],
                ["Task_1.camunda:jobPriority", "mixed"],
                ["Start_1.name", "lost"],
            ]),
        );
        tallyProperties(tally, new Map());
        tallyProperties(tally, undefined);

        expect(tally).toEqual({
            merges: 1,
            unreadable: 1,
            kept: 1,
            refused: 0,
            peerWins: 0,
            lost: 1,
            mixed: 1,
        });
    });
});

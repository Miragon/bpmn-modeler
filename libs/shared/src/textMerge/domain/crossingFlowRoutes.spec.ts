import { describe, expect, it } from "vitest";

import { mergeCrossingEdit } from "./crossingEdit";
import { crossingFlowRoutes, crossingRouteSides } from "./crossingFlowRoutes";

type Xy = readonly [number, number];

interface Drawing {
    readonly source?: Xy;
    readonly target?: Xy;
    readonly other?: Xy;
    readonly route?: readonly Xy[];
    readonly otherRoute?: readonly Xy[];
    readonly targetType?: string;
}

const BASE_ROUTE: readonly Xy[] = [
    [200, 140],
    [300, 140],
];

const OTHER_ROUTE: readonly Xy[] = [
    [400, 140],
    [500, 140],
];

/** Two tasks joined by Flow_1 and a third task after the second, as bpmn-js writes them. */
function bpmn({
    source = [100, 100],
    target = [300, 100],
    other = [500, 100],
    route = BASE_ROUTE,
    otherRoute = OTHER_ROUTE,
    targetType = "task",
}: Drawing = {}): string {
    const waypoints = (points: readonly Xy[]) =>
        points.map(([x, y]) => `        <di:waypoint x="${x}" y="${y}" />`).join("\n");
    const shape = (
        id: string,
        [x, y]: Xy,
    ) => `      <bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}">
        <dc:Bounds x="${x}" y="${y}" width="100" height="80" />
      </bpmndi:BPMNShape>`;
    return `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="Definitions_1">
  <bpmn:process id="Process_1">
    <bpmn:task id="Task_A" />
    <bpmn:${targetType} id="Task_B" />
    <bpmn:task id="Task_C" />
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Task_A" targetRef="Task_B" />
    <bpmn:sequenceFlow id="Flow_2" sourceRef="Task_B" targetRef="Task_C" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
${shape("Task_A", source)}
${shape("Task_B", target)}
${shape("Task_C", other)}
      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1">
${waypoints(route)}
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="Flow_2_di" bpmnElement="Flow_2">
${waypoints(otherRoute)}
      </bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;
}

const base = bpmn();
// The peer moved Task_B up 80; bpmn-js laid Flow_1 h:h and Flow_2 from its new start.
const theirsMovedTarget = bpmn({
    target: [300, 20],
    route: [
        [200, 140],
        [250, 140],
        [250, 60],
        [300, 60],
    ],
    otherRoute: [
        [400, 60],
        [450, 60],
        [450, 140],
        [500, 140],
    ],
});
// The page moved Task_A down 80; bpmn-js laid Flow_1 from its new start.
const oursMovedSource = bpmn({
    source: [100, 180],
    route: [
        [200, 220],
        [250, 220],
        [250, 140],
        [300, 140],
    ],
});
const theirsBent = bpmn({
    route: [
        [200, 140],
        [250, 110],
        [300, 140],
    ],
});
const oursBent = bpmn({
    route: [
        [200, 140],
        [250, 170],
        [300, 140],
    ],
});

const point = ([x, y]: Xy) => ({ x, y });

describe("crossingFlowRoutes", () => {
    it("move × move, peer first: re-lays the end the page moved on the route the peer's move left", () => {
        expect(
            crossingFlowRoutes({ base, ours: oursMovedSource, theirs: theirsMovedTarget }),
        ).toEqual([
            {
                flowId: "Flow_1",
                route: [
                    [200, 220],
                    [250, 220],
                    [250, 60],
                    [300, 60],
                ].map((xy) => point(xy as unknown as Xy)),
            },
        ]);
    });

    it("move × bend, bend side first: re-lays the end the page moved on the route the peer bent", () => {
        expect(crossingFlowRoutes({ base, ours: oursMovedSource, theirs: theirsBent })).toEqual([
            {
                flowId: "Flow_1",
                // Cropped from the import's dockings, the shapes' centres: the bend is diagonal.
                route: [point([186, 180]), point([250, 110]), point([300, 125])],
            },
        ]);
    });

    it("bend × move, bend side first: re-lays the end the peer moved on the route the page bent", () => {
        const theirs = bpmn({ target: [300, 180] });
        const theirsWithRoute = theirs.replace(
            /(<bpmndi:BPMNEdge id="Flow_1_di"[^>]*>\s*)<di:waypoint x="200" y="140" \/>\s*<di:waypoint x="300" y="140" \/>/,
            `$1<di:waypoint x="200" y="140" />
        <di:waypoint x="250" y="140" />
        <di:waypoint x="250" y="220" />
        <di:waypoint x="300" y="220" />`,
        );

        expect(crossingFlowRoutes({ base, ours: oursBent, theirs: theirsWithRoute })).toEqual([
            {
                flowId: "Flow_1",
                route: [point([200, 155]), point([250, 170]), point([300, 195])],
            },
        ]);
    });

    it("leaves two bends of one flow to the other rules", () => {
        expect(crossingFlowRoutes({ base, ours: oursBent, theirs: theirsBent })).toEqual([]);
    });

    it("leaves a route only one side changed", () => {
        expect(crossingFlowRoutes({ base, ours: oursMovedSource, theirs: base })).toEqual([]);
    });

    it("has no route where an end changed its size or where one side moved both ends", () => {
        const resized = oursMovedSource.replace(
            'x="100" y="180" width="100"',
            'x="100" y="180" width="120"',
        );
        const bothMoved = bpmn({
            source: [100, 180],
            target: [300, 180],
            route: [
                [200, 220],
                [300, 220],
            ],
        });

        expect(crossingFlowRoutes({ base, ours: resized, theirs: theirsBent })).toEqual([
            { flowId: "Flow_1", route: undefined },
        ]);
        expect(crossingFlowRoutes({ base, ours: bothMoved, theirs: theirsBent })).toEqual([
            { flowId: "Flow_1", route: undefined },
        ]);
    });
});

interface FlowEnd {
    readonly type: string;
    readonly bounds: readonly [number, number, number, number];
}

/** One sequence flow between two shapes, as bpmn-js exports it. */
function oneFlow(source: FlowEnd, target: FlowEnd, route: readonly Xy[]): string {
    const shape = (id: string, { bounds: [x, y, width, height] }: FlowEnd) =>
        `      <bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}">
        <dc:Bounds x="${x}" y="${y}" width="${width}" height="${height}" />
      </bpmndi:BPMNShape>`;
    return `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="Definitions_1">
  <bpmn:process id="Process_1">
    <bpmn:${source.type} id="Source" />
    <bpmn:${target.type} id="Target" />
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Source" targetRef="Target" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
${shape("Source", source)}
${shape("Target", target)}
      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1">
${route.map(([x, y]) => `        <di:waypoint x="${x}" y="${y}" />`).join("\n")}
      </bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;
}

const task = (x: number, y: number): FlowEnd => ({ type: "task", bounds: [x, y, 100, 80] });

const LANES_ROUTE: readonly Xy[] = [
    [310, 230],
    [310, 450],
    [420, 450],
];

/** The lanes pair `move Task_Check x waypoint Flow_2`: bpmn-js lays the peer's bend away on the page's move. */
const lanesDroppedBend = {
    base: oneFlow(task(260, 150), task(420, 410), LANES_ROUTE),
    // The page moved the source down 80; bpmn-js shortened the first segment.
    ours: oneFlow(task(260, 230), task(420, 410), [[310, 310], ...LANES_ROUTE.slice(1)]),
    // The pairs harness's bend: the ends' midpoint, 30 up.
    theirs: oneFlow(task(260, 150), task(420, 410), [
        LANES_ROUTE[0],
        [365, 310],
        ...LANES_ROUTE.slice(1),
    ]),
};

describe("crossingFlowRoutes where bpmn-js lays a bend away", () => {
    it("move × bend: has no route where the re-laid end drops the peer's bend (lanes: move Task_Check x bend Flow_2)", () => {
        expect(crossingFlowRoutes(lanesDroppedBend)).toEqual([
            { flowId: "Flow_1", route: undefined },
        ]);
    });

    it("move × bend and bend × move: has no route where the re-laid end drops the bend (fuzz seed 3037, case 31)", () => {
        const event = { type: "intermediateThrowEvent", bounds: [265, 310, 36, 36] } as const;
        const sides = {
            base: oneFlow(event, task(538, 288), [
                [301, 328],
                [538, 328],
            ]),
            ours: oneFlow(event, task(434, 368), [
                [301, 328],
                [368, 328],
                [368, 408],
                [434, 408],
            ]),
            theirs: oneFlow(event, task(538, 288), [
                [301, 328],
                [420, 387],
                [538, 328],
            ]),
        };

        expect(crossingFlowRoutes(sides)).toEqual([{ flowId: "Flow_1", route: undefined }]);
        // Bend side first: the page's bend is the route, the peer's moved end re-laid.
        expect(
            crossingFlowRoutes({ base: sides.base, ours: sides.theirs, theirs: sides.ours }),
        ).toEqual([{ flowId: "Flow_1", route: undefined }]);
    });

    it("keeps a route that holds every bend point the bend side added", () => {
        expect(crossingFlowRoutes({ base, ours: oursMovedSource, theirs: theirsBent })).toEqual([
            { flowId: "Flow_1", route: [point([186, 180]), point([250, 110]), point([300, 125])] },
        ]);
    });
});

describe("mergeCrossingEdit with derived routes", () => {
    it("writes the derived route of a flow whose two ends the sides moved", () => {
        const sides = { base, ours: oursMovedSource, theirs: theirsMovedTarget };
        const merge = mergeCrossingEdit(sides, { deriveRoutes: true });

        expect(merge).toMatchObject({ kind: "merged", routesNotDerived: [] });
        const text = merge.kind === "merged" ? merge.text : "";
        expect(text).toContain(`<bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1">
        <di:waypoint x="200" y="220" />
        <di:waypoint x="250" y="220" />
        <di:waypoint x="250" y="60" />
        <di:waypoint x="300" y="60" />
      </bpmndi:BPMNEdge>`);
        expect(text).toContain('<dc:Bounds x="100" y="180" width="100" height="80" />');
        expect(text).toContain('<dc:Bounds x="300" y="20" width="100" height="80" />');
    });

    it("merges the route by line and names no flow without the option", () => {
        const sides = { base, ours: oursMovedSource, theirs: theirsMovedTarget };

        expect(mergeCrossingEdit(sides)).toMatchObject({ kind: "merged", routesNotDerived: [] });
    });

    it("names a flow whose route cannot be derived, for the gate to refuse", () => {
        expect(mergeCrossingEdit(lanesDroppedBend, { deriveRoutes: true })).toMatchObject({
            kind: "merged",
            routesNotDerived: ["Flow_1"],
        });
    });

    it("writes each derived route into all three sides, so the line merge leaves it alone", () => {
        const sides = { base, ours: oursMovedSource, theirs: theirsMovedTarget };

        expect(crossingRouteSides(sides)).toEqual({
            base: base.replace(BASE_FLOW_1, DERIVED_FLOW_1),
            ours: oursMovedSource.replace(
                /<bpmndi:BPMNEdge id="Flow_1_di"[\s\S]*?<\/bpmndi:BPMNEdge>/,
                DERIVED_FLOW_1,
            ),
            theirs: theirsMovedTarget.replace(
                /<bpmndi:BPMNEdge id="Flow_1_di"[\s\S]*?<\/bpmndi:BPMNEdge>/,
                DERIVED_FLOW_1,
            ),
            routesNotDerived: [],
        });
    });
});

const BASE_FLOW_1 = `<bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1">
        <di:waypoint x="200" y="140" />
        <di:waypoint x="300" y="140" />
      </bpmndi:BPMNEdge>`;

const DERIVED_FLOW_1 = `<bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1">
        <di:waypoint x="200" y="220" />
        <di:waypoint x="250" y="220" />
        <di:waypoint x="250" y="60" />
        <di:waypoint x="300" y="60" />
      </bpmndi:BPMNEdge>`;

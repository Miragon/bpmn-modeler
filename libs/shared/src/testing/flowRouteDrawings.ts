export type Xy = readonly [number, number];

export const point = ([x, y]: Xy) => ({ x, y });

export interface ThreeTasks {
    readonly source?: Xy;
    readonly target?: Xy;
    readonly other?: Xy;
    readonly route?: readonly Xy[];
    readonly otherRoute?: readonly Xy[];
}

export const BASE_ROUTE: readonly Xy[] = [
    [200, 140],
    [300, 140],
];

const OTHER_ROUTE: readonly Xy[] = [
    [400, 140],
    [500, 140],
];

const waypoints = (points: readonly Xy[]) =>
    points.map(([x, y]) => `        <di:waypoint x="${x}" y="${y}" />`).join("\n");

const DEFINITIONS =
    '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="Definitions_1">';

/** Task_A, Task_B and Task_C, joined by Flow_1 and Flow_2, as bpmn-js writes them. */
export function threeTasks({
    source = [100, 100],
    target = [300, 100],
    other = [500, 100],
    route = BASE_ROUTE,
    otherRoute = OTHER_ROUTE,
}: ThreeTasks = {}): string {
    const shape = (
        id: string,
        [x, y]: Xy,
    ) => `      <bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}">
        <dc:Bounds x="${x}" y="${y}" width="100" height="80" />
      </bpmndi:BPMNShape>`;
    return `<?xml version="1.0" encoding="UTF-8"?>
${DEFINITIONS}
  <bpmn:process id="Process_1">
    <bpmn:task id="Task_A" />
    <bpmn:task id="Task_B" />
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

export interface FlowEnd {
    readonly type: string;
    readonly bounds: readonly [number, number, number, number];
}

export const task = (x: number, y: number): FlowEnd => ({ type: "task", bounds: [x, y, 100, 80] });

/** One flow of `flowType` from `Source` to `Target`, as bpmn-js writes it. */
export function oneFlow(
    source: FlowEnd,
    target: FlowEnd,
    route: readonly Xy[],
    flowType = "sequenceFlow",
): string {
    const shape = (id: string, { bounds: [x, y, width, height] }: FlowEnd) =>
        `      <bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}">
        <dc:Bounds x="${x}" y="${y}" width="${width}" height="${height}" />
      </bpmndi:BPMNShape>`;
    return `<?xml version="1.0" encoding="UTF-8"?>
${DEFINITIONS}
  <bpmn:process id="Process_1">
    <bpmn:${source.type} id="Source" />
    <bpmn:${target.type} id="Target" />
    <bpmn:${flowType} id="Flow_1" sourceRef="Source" targetRef="Target" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
${shape("Source", source)}
${shape("Target", target)}
      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1">
${waypoints(route)}
      </bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;
}

/** The base, with Task_A, Task_B and Task_C side by side. */
export const base = threeTasks();

/** What bpmn-js lays for Flow_1 on the base after a move of Task_A down 80 alone. */
export const MOVED_SOURCE_ROUTE: readonly Xy[] = [
    [200, 220],
    [250, 220],
    [250, 140],
    [300, 140],
];

/** What bpmn-js lays for Flow_1 on the base after a move of Task_B up 80 alone. */
export const MOVED_TARGET_ROUTE: readonly Xy[] = [
    [200, 140],
    [250, 140],
    [250, 60],
    [300, 60],
];

/** The peer moved Task_B up 80; bpmn-js laid Flow_1 h:h and Flow_2 from its new start. */
export const theirsMovedTarget = threeTasks({
    target: [300, 20],
    route: MOVED_TARGET_ROUTE,
    otherRoute: [
        [400, 60],
        [450, 60],
        [450, 140],
        [500, 140],
    ],
});

/** The page moved Task_A down 80; bpmn-js laid Flow_1 from its new start. */
export const oursMovedSource = threeTasks({ source: [100, 180], route: MOVED_SOURCE_ROUTE });

export const theirsBent = threeTasks({
    route: [
        [200, 140],
        [250, 110],
        [300, 140],
    ],
});

export const oursBent = threeTasks({
    route: [
        [200, 140],
        [250, 170],
        [300, 140],
    ],
});

/** What bpmn-js lays for Flow_1 after the peer's move of Task_B, then the page's of Task_A. */
export const MOVED_BOTH_ENDS_ROUTE: readonly Xy[] = [
    [200, 220],
    [250, 220],
    [250, 60],
    [300, 60],
];

const LANES_ROUTE: readonly Xy[] = [
    [310, 230],
    [310, 450],
    [420, 450],
];

/** The lanes pair `move Task_Check x waypoint Flow_2`, rebuilt on one flow. */
export const lanesDroppedBend = {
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

/** The gateway pair `move Gateway_Approved x move EndEvent_Rejected and waypoint Flow_5`, rebuilt on one flow. */
export const gatewayDroppedBend = (() => {
    const gateway = (y: number): FlowEnd => ({
        type: "exclusiveGateway",
        bounds: [395, y, 50, 50],
    });
    const rejected = (y: number): FlowEnd => ({ type: "endEvent", bounds: [402, y, 36, 36] });
    return {
        base: oneFlow(gateway(175), rejected(322), [
            [420, 225],
            [420, 322],
        ]),
        ours: oneFlow(gateway(205), rejected(322), [
            [420, 255],
            [420, 322],
        ]),
        // The bend, between the ends' middle and 40 up, lies above the gateway's lower tip.
        theirs: oneFlow(gateway(175), rejected(282), [
            [420, 225],
            [420, 214],
            [420, 282],
        ]),
    };
})();

/** Fuzz seed 3037, case 31: the page moved the target, the peer bent the flow. */
export const fuzzCase31 = (() => {
    const event: FlowEnd = { type: "intermediateThrowEvent", bounds: [265, 310, 36, 36] };
    return {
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
})();

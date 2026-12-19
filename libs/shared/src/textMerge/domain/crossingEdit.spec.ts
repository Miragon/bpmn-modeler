import { describe, expect, it } from "vitest";

import {
    base as threeTasksBase,
    MOVED_BOTH_ENDS_ROUTE,
    oursMovedSource,
    point,
    theirsMovedTarget,
    threeTasks,
} from "../../testing/flowRouteDrawings";
import { crossedRoutesOf, routeSidesOf } from "./crossedRoutes";
import { type CrossingEditMerge, mergeCrossingEdit } from "./crossingEdit";

// Formatted as our modeler exports a model: one element or DI node per line.
const BASE = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" id="Definitions_Order">
  <bpmn:process id="Process_Order" isExecutable="true">
    <bpmn:task id="Task_Check" name="Check order" />
    <bpmn:task id="Task_Ship" name="Ship order" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_Order">
    <bpmndi:BPMNPlane id="BPMNPlane_Order" bpmnElement="Process_Order">
      <bpmndi:BPMNShape id="Task_Check_di" bpmnElement="Task_Check">
        <dc:Bounds x="160" y="80" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_Ship_di" bpmnElement="Task_Ship">
        <dc:Bounds x="320" y="80" width="100" height="80" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

function renamed(text: string, from: string, to: string): string {
    return text.replace(`name="${from}"`, `name="${to}"`);
}

function movedShip(text: string): string {
    return text.replace('<dc:Bounds x="320" y="80"', '<dc:Bounds x="320" y="240"');
}

function withTask(text: string, id: string): string {
    return text.replace(
        "  </bpmn:process>",
        `    <bpmn:task id="${id}" name="${id}" />\n  </bpmn:process>`,
    );
}

function numberedLines(count: number, label: (index: number) => string): string {
    return Array.from({ length: count }, (_, index) => label(index)).join("\n");
}

const LONG_BASE = numberedLines(2000, (index) => `line ${index}`);
const LONG_EDIT = numberedLines(2000, (index) =>
    index < 501 ? `edited ${index}` : `line ${index}`,
);
const LONG_OTHER = LONG_BASE.replace("line 1999", "other line 1999");

describe("mergeCrossingEdit", () => {
    it.each<[string, { base: string; ours: string; theirs: string }, CrossingEditMerge]>([
        [
            "merges renames of different elements",
            {
                base: BASE,
                ours: renamed(BASE, "Ship order", "Send order"),
                theirs: renamed(BASE, "Check order", "Verify order"),
            },
            {
                kind: "merged",
                routesNotDerived: [],
                routesDerived: [],
                text: renamed(
                    renamed(BASE, "Check order", "Verify order"),
                    "Ship order",
                    "Send order",
                ),
            },
        ],
        [
            "merges a move of one element into a rename of another",
            {
                base: BASE,
                ours: movedShip(BASE),
                theirs: renamed(BASE, "Check order", "Verify order"),
            },
            {
                kind: "merged",
                routesNotDerived: [],
                routesDerived: [],
                text: movedShip(renamed(BASE, "Check order", "Verify order")),
            },
        ],
        [
            "refuses renames of the same element as a change of the same lines",
            {
                base: BASE,
                ours: renamed(BASE, "Ship order", "Send order"),
                theirs: renamed(BASE, "Ship order", "Post order"),
            },
            { kind: "sameLines" },
        ],
        [
            "refuses an edit past the line bound",
            { base: LONG_BASE, ours: LONG_EDIT, theirs: LONG_OTHER },
            { kind: "lineBound" },
        ],
        [
            "refuses a change of the document past the line bound",
            { base: LONG_BASE, ours: LONG_OTHER, theirs: LONG_EDIT },
            { kind: "lineBound" },
        ],
        [
            "merges a page edit with Unix line breaks into a document with Windows ones and writes Unix ones",
            {
                base: BASE.replace(/\n/g, "\r\n"),
                ours: renamed(BASE, "Ship order", "Send order"),
                theirs: renamed(BASE, "Check order", "Verify order").replace(/\n/g, "\r\n"),
            },
            {
                kind: "merged",
                routesNotDerived: [],
                routesDerived: [],
                text: renamed(
                    renamed(BASE, "Check order", "Verify order"),
                    "Ship order",
                    "Send order",
                ),
            },
        ],
        [
            "finds nothing to merge in an edit that changed nothing",
            { base: BASE, ours: BASE, theirs: renamed(BASE, "Check order", "Verify order") },
            { kind: "alreadyMerged" },
        ],
        [
            "finds nothing to merge in an edit the document already holds",
            {
                base: BASE,
                ours: renamed(BASE, "Ship order", "Send order"),
                theirs: renamed(BASE, "Ship order", "Send order"),
            },
            { kind: "alreadyMerged" },
        ],
        [
            "puts an element both added alike in once",
            {
                base: BASE,
                ours: withTask(movedShip(BASE), "Task_New"),
                theirs: withTask(BASE, "Task_New"),
            },
            {
                kind: "merged",
                routesNotDerived: [],
                routesDerived: [],
                text: withTask(movedShip(BASE), "Task_New"),
            },
        ],
    ])("%s", (_case, sides, outcome) => {
        expect(mergeCrossingEdit(sides)).toEqual(outcome);
    });

    it("keeps the document's change where the edit's lines would have to replace it", () => {
        const sides = {
            base: BASE,
            ours: renamed(BASE, "Check order", "Check the order"),
            theirs: renamed(BASE, "Check order", "Verify order"),
        };

        expect(mergeCrossingEdit(sides)).toEqual({ kind: "sameLines" });
    });

    it("keeps an edit of a pasted copy in that copy where the document moved another copy past it", () => {
        const copy = (id: string, channel = "mail") =>
            [
                `    <bpmn:serviceTask id="${id}" name="Send mail" camunda:topic="send-mail">`,
                "      <bpmn:extensionElements>",
                "        <camunda:properties>",
                `          <camunda:property name="channel" value="${channel}" />`,
                "        </camunda:properties>",
                "      </bpmn:extensionElements>",
                "    </bpmn:serviceTask>",
            ].join("\n");
        const withCopies = (...copies: string[]) =>
            BASE.replace("  </bpmn:process>", `${copies.join("\n")}\n  </bpmn:process>`);
        const sides = {
            base: withCopies(copy("A"), copy("B"), copy("C")),
            theirs: withCopies(copy("A"), copy("C"), copy("B")),
            ours: withCopies(copy("A"), copy("B"), copy("C", "sms")),
        };

        expect(mergeCrossingEdit(sides)).toMatchObject({
            kind: "merged",
            text: withCopies(copy("A"), copy("C", "sms"), copy("B")),
        });
    });
});

describe("mergeCrossingEdit element by element where the line merge refuses", () => {
    const withPriority = (text: string) =>
        text.replace('name="Ship order" />', 'name="Ship order" camunda:jobPriority="5" />');

    it("merges a rename and an attribute of one element, whose lines both changed", () => {
        expect(
            mergeCrossingEdit({
                base: BASE,
                ours: renamed(BASE, "Ship order", "Send order"),
                theirs: withPriority(BASE),
            }),
        ).toEqual({
            kind: "merged",
            routesNotDerived: [],
            routesDerived: [],
            byElement: true,
            text: renamed(withPriority(BASE), "Ship order", "Send order"),
        });
    });

    it("finds nothing to merge where the document already holds the edit beside its own change", () => {
        expect(
            mergeCrossingEdit({
                base: BASE,
                ours: renamed(BASE, "Ship order", "Send order"),
                theirs: renamed(withPriority(BASE), "Ship order", "Send order"),
            }),
        ).toEqual({ kind: "alreadyMerged" });
    });

    it("leaves an edit past the line bound to the bound, though each element's change is small", () => {
        const tasks = (name: (index: number) => string) =>
            BASE.replace(
                / {4}<bpmn:task id="Task_Check"[^]*?(?= {2}<\/bpmn:process>)/,
                numberedLines(
                    600,
                    (index) => `    <bpmn:task id="Task_${index}" name="${name(index)}" />`,
                ) + "\n",
            );
        const base = tasks((index) => `Task ${index}`);
        expect(
            mergeCrossingEdit({
                base,
                ours: tasks((index) => `Task ${index} [L]`),
                theirs: base.replace(
                    'name="Task 0" />',
                    'name="Task 0" camunda:jobPriority="5" />',
                ),
            }),
        ).toEqual({ kind: "lineBound" });
    });

    it("merges by element a rename and an attribute of one element beside a comment our side added", () => {
        const ours = renamed(BASE, "Ship order", "Send order").replace(
            "  </bpmn:process>",
            '    <!-- <bpmn:task id="Task_Ship" /> -->\n  </bpmn:process>',
        );
        expect(mergeCrossingEdit({ base: BASE, ours, theirs: withPriority(BASE) })).toEqual({
            kind: "merged",
            routesNotDerived: [],
            routesDerived: [],
            byElement: true,
            text: ours.replace(
                'name="Send order" />',
                'name="Send order" camunda:jobPriority="5" />',
            ),
        });
    });

    it("keeps a clean line merge of a text the element merge cannot read", () => {
        const commented = BASE.replace(
            "  </bpmn:process>",
            '    <bpmn:task id="Task_Check" />\n  </bpmn:process>',
        );
        expect(
            mergeCrossingEdit({
                base: commented,
                ours: renamed(commented, "Check order", "Review order"),
                theirs: renamed(commented, "Ship order", "Send order"),
            }),
        ).toEqual({
            kind: "merged",
            routesNotDerived: [],
            routesDerived: [],
            text: renamed(
                renamed(commented, "Check order", "Review order"),
                "Ship order",
                "Send order",
            ),
        });
    });

    it.each([
        [
            "an element our side deleted and the peer renamed",
            BASE.replace('    <bpmn:task id="Task_Ship" name="Ship order" />\n', "").replace(
                / {6}<bpmndi:BPMNShape id="Task_Ship_di"[^]*?<\/bpmndi:BPMNShape>\n/,
                "",
            ),
            renamed(BASE, "Ship order", "Post order"),
        ],
        [
            "a text the element merge cannot read",
            renamed(BASE, "Ship order", "Send order").replace(
                "  </bpmn:process>",
                '    <bpmn:task id="Task_Check" />\n  </bpmn:process>',
            ),
            withPriority(BASE),
        ],
    ])("refuses %s as a change of the same lines", (_case, ours, theirs) => {
        expect(mergeCrossingEdit({ base: BASE, ours, theirs })).toEqual({ kind: "sameLines" });
    });
});

describe("mergeCrossingEdit of a text that runs over lines", () => {
    const TEXTS = BASE.replace(
        '    <bpmn:task id="Task_Check" name="Check order" />\n',
        [
            '    <bpmn:scriptTask id="Task_Check" name="Check order" scriptFormat="groovy">',
            "      <bpmn:script>def a = 1",
            "def b = 2",
            "def c = 3",
            "return a + b + c</bpmn:script>",
            "    </bpmn:scriptTask>",
            '    <bpmn:sequenceFlow id="Flow_1" sourceRef="Task_Check" targetRef="Task_Ship">',
            "      <bpmn:conditionExpression>${a &gt; 1",
            "&amp;&amp; b &lt; 2",
            "&amp;&amp; c == 3}</bpmn:conditionExpression>",
            "    </bpmn:sequenceFlow>",
            '    <bpmn:serviceTask id="Task_Call" name="Call" camunda:expression="${svc.call()}">',
            "      <bpmn:extensionElements>",
            "        <camunda:inputOutput>",
            '          <camunda:inputParameter name="payload">line one',
            "line two",
            "line three",
            "line four</camunda:inputParameter>",
            '          <camunda:inputParameter name="mapped">',
            '            <camunda:script scriptFormat="javascript">var x = 1;',
            "var y = 2;",
            "x + y;</camunda:script>",
            "          </camunda:inputParameter>",
            "        </camunda:inputOutput>",
            "      </bpmn:extensionElements>",
            "    </bpmn:serviceTask>",
            '    <bpmn:startEvent id="Start_Timer">',
            '      <bpmn:timerEventDefinition id="Timer_1">',
            "        <bpmn:timeDate>${dateTime()",
            ".plusDays(1)",
            ".withHourOfDay(9)",
            ".toDate()}</bpmn:timeDate>",
            "      </bpmn:timerEventDefinition>",
            "    </bpmn:startEvent>",
            "",
        ].join("\n"),
    );
    const edited = (...changes: [string, string][]) =>
        changes.reduce((text, [from, to]) => {
            expect(text).toContain(from);
            return text.replace(from, to);
        }, TEXTS);

    it.each<[string, [string, string], [string, string]]>([
        ["a script", ["def b = 2", "def b = 20"], ["def c = 3", "def c = 30"]],
        ["a condition", ["b &lt; 2", "b &lt; 20"], ["c == 3}", "c == 30}"]],
        ["a parameter's value", ["line two", "line 2"], ["line four<", "line 4<"]],
        ["a parameter's script", ["var x = 1;", "var x = 10;"], ["x + y;", "x * y;"]],
        ["a timer's text", [".plusDays(1)", ".plusDays(2)"], [".toDate()}", ".toDate().plus(1)}"]],
    ])(
        "refuses %s each side changed on another line as a change of the same lines",
        (_case, ourChange, theirChange) => {
            expect(
                mergeCrossingEdit({
                    base: TEXTS,
                    ours: edited(ourChange),
                    theirs: edited(theirChange),
                }),
            ).toEqual({ kind: "sameLines" });
        },
    );

    it.each<[string, [string, string][], [string, string][], string | "alreadyMerged"]>([
        [
            "our change of a script that holds the document's",
            [
                ["def b = 2", "def b = 20"],
                ["return a + b + c<", "return a * b * c<"],
            ],
            [["def b = 2", "def b = 20"]],
            "ours",
        ],
        [
            "a change of a condition both made alike, once, beside our rename",
            [
                ["b &lt; 2", "b &lt; 20"],
                ['name="Ship order"', 'name="Send order"'],
            ],
            [["b &lt; 2", "b &lt; 20"]],
            "ours",
        ],
        [
            "a script only we changed beside the document's change of a parameter",
            [["def c = 3", "def c = 30"]],
            [["line two", "line 2"]],
            "both",
        ],
    ])("writes %s", (_case, ourChanges, theirChanges, expected) => {
        expect(
            mergeCrossingEdit({
                base: TEXTS,
                ours: edited(...ourChanges),
                theirs: edited(...theirChanges),
            }),
        ).toEqual({
            kind: "merged",
            routesNotDerived: [],
            routesDerived: [],
            text:
                expected === "ours"
                    ? edited(...ourChanges)
                    : edited(...ourChanges, ...theirChanges),
        });
    });

    it("finds nothing to merge where the document's change of a script holds ours", () => {
        expect(
            mergeCrossingEdit({
                base: TEXTS,
                ours: edited(["def b = 2", "def b = 20"]),
                theirs: edited(["def b = 2", "def b = 20"], ["return a + b + c<", "return 0<"]),
            }),
        ).toEqual({ kind: "alreadyMerged" });
    });
});

describe("mergeCrossingEdit with derived routes", () => {
    const derivedEdge = /<bpmndi:BPMNEdge id="Flow_1_di"[\s\S]*?<\/bpmndi:BPMNEdge>/.exec(
        threeTasks({ route: MOVED_BOTH_ENDS_ROUTE }),
    )![0];
    const sides = { base: threeTasksBase, ours: oursMovedSource, theirs: theirsMovedTarget };
    const crossed = crossedRoutesOf(sides);
    const routes = routeSidesOf(
        crossed,
        new Map([
            ...crossed.relays.map((relay) => [relay, MOVED_BOTH_ENDS_ROUTE.map(point)] as const),
            ...crossed.movesAlone.map((move) => [move.relay, move.drawn] as const),
        ]),
    );

    it("writes the derived route of a flow whose two ends the sides moved", () => {
        const merge = mergeCrossingEdit(sides, routes);

        expect(merge).toEqual({
            kind: "merged",
            routesNotDerived: [],
            routesDerived: ["Flow_1"],
            text: threeTasks({
                source: [100, 180],
                target: [300, 20],
                route: MOVED_BOTH_ENDS_ROUTE,
                otherRoute: [
                    [400, 60],
                    [450, 60],
                    [450, 140],
                    [500, 140],
                ],
            }),
        });
        expect(merge.kind === "merged" && merge.text).toContain(derivedEdge);
    });

    it("merges the route by line without derived sides, into one neither side drew", () => {
        const merge = mergeCrossingEdit(sides);

        expect(merge).toMatchObject({ kind: "merged", routesNotDerived: [], routesDerived: [] });
        expect(merge.kind === "merged" && merge.text).not.toContain(derivedEdge);
    });

    it("names the flows whose route was not derived, for the gate to refuse", () => {
        const renames = {
            base: BASE,
            ours: renamed(BASE, "Ship order", "Send order"),
            theirs: renamed(BASE, "Check order", "Verify order"),
        };

        expect(
            mergeCrossingEdit(renames, {
                ...renames,
                routesNotDerived: ["Flow_9"],
                routesDerived: [],
            }),
        ).toMatchObject({
            kind: "merged",
            routesNotDerived: ["Flow_9"],
        });
    });

    it("finds nothing to merge where the document already holds the edit and the derived route", () => {
        const theirs = theirsMovedTarget
            .replace('<dc:Bounds x="100" y="100"', '<dc:Bounds x="100" y="180"')
            .replace(/<bpmndi:BPMNEdge id="Flow_1_di"[\s\S]*?<\/bpmndi:BPMNEdge>/, derivedEdge);
        const withDerived = (text: string) =>
            text.replace(/<bpmndi:BPMNEdge id="Flow_1_di"[\s\S]*?<\/bpmndi:BPMNEdge>/, derivedEdge);
        const held = { base: threeTasksBase, ours: oursMovedSource, theirs };

        expect(
            mergeCrossingEdit(held, {
                base: withDerived(threeTasksBase),
                ours: withDerived(oursMovedSource),
                theirs,
                routesNotDerived: [],
                routesDerived: ["Flow_1"],
            }),
        ).toEqual({ kind: "alreadyMerged" });
    });

    it("hands a merge that equals the document to the gate where a route was not derived", () => {
        const held = {
            base: BASE,
            ours: renamed(BASE, "Ship order", "Send order"),
            theirs: renamed(BASE, "Ship order", "Send order"),
        };

        expect(
            mergeCrossingEdit(held, { ...held, routesNotDerived: ["Flow_1"], routesDerived: [] }),
        ).toEqual({
            kind: "merged",
            text: held.theirs,
            routesNotDerived: ["Flow_1"],
            routesDerived: [],
        });
    });
});

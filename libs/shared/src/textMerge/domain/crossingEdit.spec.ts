import { describe, expect, it } from "vitest";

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
            { kind: "merged", routesNotDerived: [], text: withTask(movedShip(BASE), "Task_New") },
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

    // Spike #3037 E2, Way 4 "scoped": the element-keyed merge only where the line merge refuses.
    describe("with the element-keyed merge behind the line merge", () => {
        const ELEMENT_KEYED = { elementKeyed: true } as const;
        const withPriority = (text: string) =>
            text.replace('name="Ship order" />', 'name="Ship order" camunda:jobPriority="5" />');

        it("merges a rename and an attribute of one element that the line merge refuses", () => {
            const sides = {
                base: BASE,
                ours: renamed(BASE, "Ship order", "Send order"),
                theirs: withPriority(BASE),
            };

            expect(mergeCrossingEdit(sides)).toEqual({ kind: "sameLines" });
            expect(mergeCrossingEdit(sides, ELEMENT_KEYED)).toEqual({
                kind: "merged",
                routesNotDerived: [],
                text: renamed(withPriority(BASE), "Ship order", "Send order"),
            });
        });

        it("leaves a merge the line merge makes as it makes it", () => {
            const sides = {
                base: BASE,
                ours: movedShip(BASE),
                theirs: renamed(BASE, "Check order", "Verify order"),
            };

            expect(mergeCrossingEdit(sides, ELEMENT_KEYED)).toEqual(mergeCrossingEdit(sides));
        });

        it.each([
            [
                "a rename of one element on both sides",
                renamed(BASE, "Ship order", "Send order"),
                renamed(BASE, "Ship order", "Post order"),
            ],
            [
                "our delete of an element the peer renamed",
                BASE.replace('    <bpmn:task id="Task_Ship" name="Ship order" />\n', "").replace(
                    / {6}<bpmndi:BPMNShape id="Task_Ship_di"[^]*?<\/bpmndi:BPMNShape>\n/,
                    "",
                ),
                renamed(BASE, "Ship order", "Post order"),
            ],
        ])("refuses %s as the line merge does", (_case, ours, theirs) => {
            expect(mergeCrossingEdit({ base: BASE, ours, theirs }, ELEMENT_KEYED)).toEqual({
                kind: "sameLines",
            });
        });
    });
});

import { describe, expect, it } from "vitest";

import { lineAnchors } from "./lineAnchors";
import { textReading } from "./textReading";

// The anchored line merge's rule: lines that carry an id as markup.
function idLineAnchors(from: readonly string[], to: readonly string[]) {
    const [fromText, toText] = [from, to].map((lines) => textReading(lines.join("\n")));
    return lineAnchors(from, to, (fromIndex, toIndex) =>
        [fromText.idsOn(fromIndex), toText.idsOn(toIndex)].every((ids) => ids.length > 0),
    );
}

const open = (id: string) => `    <bpmn:task id="${id}" name="Send mail">`;
const CLOSE = "    </bpmn:task>";

describe("idLineAnchors", () => {
    it.each([
        {
            rule: "pairs each id line that stands once in each text",
            from: [open("A"), CLOSE, open("B"), CLOSE],
            to: [
                open("A"),
                "      <bpmn:documentation>Note</bpmn:documentation>",
                CLOSE,
                open("B"),
                CLOSE,
            ],
            anchors: [
                [0, 0],
                [2, 3],
            ],
        },
        {
            rule: "pairs no line without an id, however unique",
            from: ["<bpmn:incoming>Flow_1</bpmn:incoming>", '<dc:Bounds x="1" y="2" />'],
            to: ["<bpmn:incoming>Flow_1</bpmn:incoming>", '<dc:Bounds x="1" y="2" />'],
            anchors: [],
        },
        {
            rule: "pairs no id line that stands twice in the first text",
            from: [open("A"), CLOSE, open("A"), CLOSE, open("B")],
            to: [open("A"), CLOSE, open("B")],
            anchors: [[4, 2]],
        },
        {
            rule: "pairs no id line that stands twice in the second text",
            from: [open("A"), open("B")],
            to: [open("A"), open("B"), open("B")],
            anchors: [[0, 0]],
        },
        {
            rule: "pairs no id line the other text lacks",
            from: [open("A"), open("B"), open("C")],
            to: [open("A"), open("C")],
            anchors: [
                [0, 0],
                [2, 1],
            ],
        },
        {
            rule: "keeps the longest run that rises in both texts where a block moved",
            from: [open("A"), CLOSE, open("B"), CLOSE, open("C"), CLOSE, open("D"), CLOSE],
            to: [open("A"), CLOSE, open("C"), CLOSE, open("D"), CLOSE, open("B"), CLOSE],
            anchors: [
                [0, 0],
                [4, 2],
                [6, 4],
            ],
        },
        {
            rule: "keeps one of two anchors that swapped places",
            from: [open("A"), open("B")],
            to: [open("B"), open("A")],
            anchors: [[1, 0]],
        },
        {
            rule: "reads an id in single quotes",
            from: ["<bpmn:task id='A'>", "x"],
            to: ["<bpmn:task id='A'>", "y"],
            anchors: [[0, 0]],
        },
        {
            rule: "reads no other attribute that ends in id",
            from: ['<bpmndi:BPMNShape bpmnElement="A">', '<camunda:property camunda:id="A" />'],
            to: ['<bpmndi:BPMNShape bpmnElement="A">', '<camunda:property camunda:id="A" />'],
            anchors: [],
        },
        {
            rule: "pairs no line whose id stands in a comment",
            from: ["<!-- was", open("A"), "-->", open("B")],
            to: ["<!-- was", open("A"), "-->", open("B")],
            anchors: [[3, 3]],
        },
        { rule: "pairs nothing in empty texts", from: [], to: [], anchors: [] },
        { rule: "pairs nothing where one text is empty", from: [open("A")], to: [], anchors: [] },
    ])("$rule", ({ from, to, anchors }) => {
        expect(idLineAnchors(from, to)).toEqual(anchors);
    });

    it("keeps the anchors in the order both texts give them", () => {
        const from = Array.from({ length: 40 }, (_, index) => open(`T${index}`));
        const to = [...from].reverse().slice(0, 10).concat(from.slice(0, 30));

        const anchors = idLineAnchors(from, to);

        expect(anchors).toHaveLength(30);
        for (let index = 1; index < anchors.length; index++) {
            expect(anchors[index][0]).toBeGreaterThan(anchors[index - 1][0]);
            expect(anchors[index][1]).toBeGreaterThan(anchors[index - 1][1]);
        }
    });
});

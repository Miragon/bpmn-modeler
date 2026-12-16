import { describe, expect, it } from "vitest";

import { bpmnElementIdsChangedBetween, elementsChangedBeyondEdit } from "./bpmnElementBlocks";
import { mergeCrossingEdit } from "./crossingEdit";
import { MAX_LINE_EDITS } from "./lineMerge";

// Two service tasks of one job type: every line but the first is the same.
function task(id: string, channel = "mail", tag = "serviceTask"): string[] {
    return [
        `    <bpmn:${tag} id="${id}" name="Send ${id}" camunda:topic="send-mail">`,
        "      <bpmn:extensionElements>",
        "        <camunda:properties>",
        `          <camunda:property name="channel" value="${channel}" />`,
        "        </camunda:properties>",
        "      </bpmn:extensionElements>",
        `    </bpmn:${tag}>`,
    ];
}

const documentOf = (...tasks: string[][]): string =>
    [
        '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="Definitions_1">',
        '  <bpmn:process id="Process_1">',
        ...tasks.flat(),
        "  </bpmn:process>",
        "</bpmn:definitions>",
        "",
    ].join("\n");

const BASE = documentOf(task("A"), task("B"), task("C"));

function mergedText(theirs: string, ours: string): string {
    const merge = mergeCrossingEdit({ base: BASE, theirs, ours });
    if (merge.kind !== "merged") throw new Error(`not merged: ${merge.kind}`);
    return merge.text;
}

describe("bpmnElementIdsChangedBetween", () => {
    it("names the element whose own lines changed, not the ones that only moved", () => {
        const edited = documentOf(task("A"), task("C"), task("B", "sms"));

        expect(bpmnElementIdsChangedBetween(BASE, edited)).toEqual(["B"]);
    });

    it("names nothing for an edit that only reorders blocks", () => {
        expect(
            bpmnElementIdsChangedBetween(BASE, documentOf(task("C"), task("A"), task("B"))),
        ).toEqual([]);
    });

    it("cannot tell past the line diff's bound", () => {
        const many = (prefix: string) =>
            Array.from(
                { length: MAX_LINE_EDITS + 1 },
                (_, index) => `<a id="${prefix}${index}" />`,
            ).join("\n");

        expect(bpmnElementIdsChangedBetween(many("X"), many("Y"))).toBeUndefined();
    });
});

describe("elementsChangedBeyondEdit", () => {
    it("names the element whose change the merge moved into a twin the document moved", () => {
        const theirs = documentOf(task("A"), task("C"), task("B"));
        const ours = documentOf(task("A"), task("B"), task("C", "sms"));
        const merged = mergedText(theirs, ours);
        // The line merge puts our change into B, the twin the document moved over C.
        expect(merged).toBe(documentOf(task("A"), task("C"), task("B", "sms")));

        expect(elementsChangedBeyondEdit(merged, { base: BASE, theirs, ours })).toEqual(["B"]);
    });

    it("names the element whose change the document made and the merge moved into a twin the edit moved", () => {
        const theirs = documentOf(task("A"), task("B"), task("C", "sms"));
        const ours = documentOf(task("A"), task("C"), task("B", "mail", "sendTask"));
        const merged = mergedText(theirs, ours);

        expect(elementsChangedBeyondEdit(merged, { base: BASE, theirs, ours })).toEqual(["C"]);
    });

    it("names nothing where each side's change stays in its element", () => {
        const theirs = documentOf(task("A", "fax"), task("B"), task("C"));
        const ours = documentOf(task("A"), task("B"), task("C", "sms"));
        const merged = mergedText(theirs, ours);

        expect(elementsChangedBeyondEdit(merged, { base: BASE, theirs, ours })).toEqual([]);
    });

    it("names both twins where the edit swapped them and the document changed one", () => {
        const theirs = documentOf(task("A", "fax"), task("B"), task("C"));
        const ours = documentOf(task("B"), task("A"), task("C"));
        const merged = mergedText(theirs, ours);
        // The document's change of A lands in B, which now stands where A stood.
        expect(merged).toBe(documentOf(task("B", "fax"), task("A"), task("C")));

        expect(elementsChangedBeyondEdit(merged, { base: BASE, theirs, ours })).toEqual(["A", "B"]);
    });

    it("names nothing where the edit only moved blocks the document's change is not in", () => {
        const theirs = documentOf(task("A"), task("B"), task("C", "fax"));
        const ours = documentOf(task("B"), task("A"), task("C"));
        const merged = mergedText(theirs, ours);

        expect(elementsChangedBeyondEdit(merged, { base: BASE, theirs, ours })).toEqual([]);
    });

    it("reads a renamed element by its base id, which its DI node keeps", () => {
        const drawn = (...ids: string[]) => [
            '  <bpmndi:BPMNDiagram id="Diagram_1">',
            '    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">',
            ...ids.map(
                (id, index) =>
                    `      <bpmndi:BPMNShape id="Shape_${index}" bpmnElement="${id}"><dc:Bounds x="${index * 200}" y="0" width="100" height="80" /></bpmndi:BPMNShape>`,
            ),
            "    </bpmndi:BPMNPlane>",
            "  </bpmndi:BPMNDiagram>",
        ];
        const withDi = (text: string, ...ids: string[]) =>
            text.replace(
                "</bpmn:definitions>",
                [...drawn(...ids), "</bpmn:definitions>"].join("\n"),
            );
        const base = withDi(BASE, "A", "B", "C");
        const theirs = withDi(
            documentOf(task("A"), task("X"), task("C")).replace('name="Send X"', 'name="Send B"'),
            "A",
            "X",
            "C",
        );
        const ours = withDi(documentOf(task("A"), task("B", "sms"), task("C")), "A", "B", "C");
        const merge = mergeCrossingEdit({ base, theirs, ours });
        if (merge.kind !== "merged") throw new Error(`not merged: ${merge.kind}`);

        expect(elementsChangedBeyondEdit(merge.text, { base, theirs, ours })).toEqual([]);
    });
});

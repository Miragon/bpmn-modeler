import { describe, expect, it } from "vitest";

import { bpmnElementIdsChangedBetween, elementsMisplacedByMerge } from "./bpmnElementBlocks";
import { mergeCrossingEdit } from "./crossingEdit";
import { lineMergeOf, MAX_LINE_EDITS, patchText } from "./lineMerge";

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

// The line merge without anchors, which puts a change into a twin, for the gate to judge.
function myersMerged({
    base,
    theirs,
    ours,
}: {
    base: string;
    theirs: string;
    ours: string;
}): string {
    const merge = lineMergeOf(base, theirs, ours, {
        sameOnce: true,
        slideDown: true,
        sameStartClash: true,
    });
    if (merge.kind !== "merged") throw new Error(`not merged: ${merge.kind}`);
    return patchText(theirs, merge.hunks);
}

const mergedText = (theirs: string, ours: string): string =>
    myersMerged({ base: BASE, theirs, ours });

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

const misplaced = (merged: string, sides: { base: string; theirs: string; ours: string }) =>
    elementsMisplacedByMerge(merged, sides).sort();

describe("elementsMisplacedByMerge", () => {
    it("names both twins where the merge moved the edit's change into the one the document moved", () => {
        const theirs = documentOf(task("A"), task("C"), task("B"));
        const ours = documentOf(task("A"), task("B"), task("C", "sms"));
        const merged = mergedText(theirs, ours);
        // The line merge puts our change into B, the twin the document moved over C.
        expect(merged).toBe(documentOf(task("A"), task("C"), task("B", "sms")));

        expect(misplaced(merged, { base: BASE, theirs, ours })).toEqual(["B", "C"]);
    });

    it("names both twins where the merge moved the document's change into the one the edit moved", () => {
        const theirs = documentOf(task("A"), task("B"), task("C", "sms"));
        const ours = documentOf(task("A"), task("C"), task("B", "mail", "sendTask"));
        const merged = mergedText(theirs, ours);

        expect(misplaced(merged, { base: BASE, theirs, ours })).toEqual(["B", "C"]);
    });

    it("names nothing where the crossing merge keeps the edit's change in its twin", () => {
        const theirs = documentOf(task("A"), task("C"), task("B"));
        const ours = documentOf(task("A"), task("B"), task("C", "sms"));
        const merge = mergeCrossingEdit({ base: BASE, theirs, ours });
        if (merge.kind !== "merged") throw new Error(`not merged: ${merge.kind}`);
        expect(merge.text).toBe(documentOf(task("A"), task("C", "sms"), task("B")));

        expect(misplaced(merge.text, { base: BASE, theirs, ours })).toEqual([]);
    });

    it("names nothing where each side's change stays in its element", () => {
        const theirs = documentOf(task("A", "fax"), task("B"), task("C"));
        const ours = documentOf(task("A"), task("B"), task("C", "sms"));
        const merged = mergedText(theirs, ours);

        expect(misplaced(merged, { base: BASE, theirs, ours })).toEqual([]);
    });

    it("names both twins where the edit swapped them and the document changed one", () => {
        const theirs = documentOf(task("A", "fax"), task("B"), task("C"));
        const ours = documentOf(task("B"), task("A"), task("C"));
        const merged = mergedText(theirs, ours);
        // The document's change of A lands in B, which now stands where A stood.
        expect(merged).toBe(documentOf(task("B", "fax"), task("A"), task("C")));

        expect(misplaced(merged, { base: BASE, theirs, ours })).toEqual(["A", "B"]);
    });

    it("names nothing where the edit only moved blocks the document's change is not in", () => {
        const theirs = documentOf(task("A"), task("B"), task("C", "fax"));
        const ours = documentOf(task("B"), task("A"), task("C"));
        const merged = mergedText(theirs, ours);

        expect(misplaced(merged, { base: BASE, theirs, ours })).toEqual([]);
    });

    describe("an element one side renamed", () => {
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

        it("is read by its base id, which its DI node keeps", () => {
            const theirs = withDi(
                documentOf(task("A"), task("X"), task("C")).replace(
                    'name="Send X"',
                    'name="Send B"',
                ),
                "A",
                "X",
                "C",
            );
            const ours = withDi(documentOf(task("A"), task("B", "sms"), task("C")), "A", "B", "C");
            const merge = mergeCrossingEdit({ base, theirs, ours });
            if (merge.kind !== "merged") throw new Error(`not merged: ${merge.kind}`);

            expect(misplaced(merge.text, { base, theirs, ours })).toEqual([]);
        });

        describe("where the merge moves another element's change into it", () => {
            const renamed = withDi(documentOf(task("A"), task("X"), task("C")), "A", "X", "C");
            const changed = withDi(
                documentOf(task("A"), task("B"), task("C", "sms")),
                "A",
                "B",
                "C",
            );
            const merged = withDi(
                documentOf(task("A"), task("X", "sms"), task("C")),
                "A",
                "X",
                "C",
            );

            it.each([
                ["the document", { base, theirs: renamed, ours: changed }],
                ["the edit", { base, theirs: changed, ours: renamed }],
            ])("is named by its new id, %s having renamed it", (_renamer, sides) => {
                expect(misplaced(merged, sides)).toEqual(["C", "X"]);
            });
        });
    });

    it("names both twins where the edit also changed the one that takes its change", () => {
        const shapes = (bx: number) =>
            [
                '<bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">',
                ...[
                    ["A", 0],
                    ["B", bx],
                    ["C", 400],
                ].map(
                    ([id, x]) =>
                        `<bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}"><dc:Bounds x="${x}" y="0" width="100" height="80" /></bpmndi:BPMNShape>`,
                ),
                "</bpmndi:BPMNPlane>",
            ].join("\n");
        const drawn = (text: string, bx: number) =>
            text.replace("</bpmn:definitions>", `${shapes(bx)}\n</bpmn:definitions>`);
        const base = drawn(BASE, 200);
        // The document moves B's block; our one edit sets C's channel and moves B's shape.
        const theirs = drawn(documentOf(task("A"), task("C"), task("B")), 200);
        const ours = drawn(documentOf(task("A"), task("B"), task("C", "sms")), 250);
        const merged = myersMerged({ base, theirs, ours });
        expect(merged).toContain(task("B", "sms").join("\n"));

        expect(misplaced(merged, { base, theirs, ours })).toEqual(["B", "C"]);
    });

    it("names an element the edit added where the merge moves the document's change into it", () => {
        const shapeOf = (id: string) => [
            `      <bpmndi:BPMNShape id="Shape_${id}" bpmnElement="${id}">`,
            `        <dc:Bounds x="${"ABCN".indexOf(id) * 200}" y="0" width="100" height="80" />`,
            "      </bpmndi:BPMNShape>",
        ];
        const drawn = (...ids: [string, string][]) =>
            documentOf(...ids.map(([id, channel]) => task(id, channel))).replace(
                "</bpmn:definitions>",
                [
                    '    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">',
                    ...ids.flatMap(([id]) => shapeOf(id)),
                    "    </bpmndi:BPMNPlane>",
                    "</bpmn:definitions>",
                ].join("\n"),
            );
        const base = drawn(["A", "mail"], ["B", "mail"], ["C", "mail"]);
        const theirs = drawn(["A", "fax"], ["B", "mail"]);
        const ours = drawn(["N", "mail"], ["A", "fax"], ["B", "mail"], ["C", "mail"]);

        expect(misplaced(myersMerged({ base, theirs, ours }), { base, theirs, ours })).toEqual([
            "N",
        ]);
    });

    it("names nothing where the edit changed one of several scripts that run over lines", () => {
        const script = (id: string, ...body: string[]) => [
            `    <bpmn:scriptTask id="${id}" scriptFormat="groovy">`,
            `      <bpmn:script>${body.join("\n")}</bpmn:script>`,
            "    </bpmn:scriptTask>",
        ];
        const scripts = (first: string, third?: string[]) =>
            documentOf(
                script("S1", "def a = 1", first, "return a + b"),
                script("S2", "def x = 1", "println x"),
                ...(third ? [script("S3", ...third)] : []),
            );
        const base = scripts("def b = 2", ["def y = 1", "println y"]);
        const ours = scripts("def b = 3", ["def y = 1", "println y"]);
        for (const theirs of [scripts("def b = 2", ["println 1"]), scripts("def b = 2")]) {
            const merge = mergeCrossingEdit({ base, theirs, ours });
            if (merge.kind !== "merged") throw new Error(`not merged: ${merge.kind}`);

            expect(misplaced(merge.text, { base, theirs, ours })).toEqual([]);
        }
    });

    it("names an element both changed alike where the merge holds that change twice", () => {
        const retries = '          <camunda:property name="retries" value="3" />';
        const withRetries = (text: string, times: number) =>
            text.replace(
                '<camunda:property name="channel" value="mail" />\n        </camunda:properties>\n      </bpmn:extensionElements>\n    </bpmn:serviceTask>\n    <bpmn:serviceTask id="C"',
                `<camunda:property name="channel" value="mail" />\n${`${retries}\n`.repeat(times)}        </camunda:properties>\n      </bpmn:extensionElements>\n    </bpmn:serviceTask>\n    <bpmn:serviceTask id="C"`,
            );
        const both = withRetries(BASE, 1);

        expect(misplaced(both, { base: BASE, theirs: both, ours: both })).toEqual([]);
        expect(misplaced(withRetries(BASE, 2), { base: BASE, theirs: both, ours: both })).toEqual([
            "B",
        ]);
    });

    it("names nothing for an element the base lacks and no DI node draws, which may be renamed", () => {
        const theirs = documentOf(task("A", "fax"), task("B"), task("C"));
        const ours = documentOf(task("X"), task("B"), task("C"));
        const merged = documentOf(task("X", "fax"), task("B"), task("C"));

        expect(misplaced(merged, { base: BASE, theirs, ours })).toEqual([]);
    });

    describe("an element one side deleted and the other changed", () => {
        const changed = documentOf(task("A", "fax"), task("B"), task("C"));
        const deleted = documentOf(task("B"), task("C", "sms"));

        it("is named where the merge holds it", () => {
            const merged = documentOf(task("A", "fax"), task("B"), task("C", "sms"));

            expect(misplaced(merged, { base: BASE, theirs: changed, ours: deleted })).toEqual([
                "A",
            ]);
            expect(misplaced(merged, { base: BASE, theirs: deleted, ours: changed })).toEqual([
                "A",
            ]);
        });

        it("is not named where the merge holds the deletion", () => {
            expect(misplaced(deleted, { base: BASE, theirs: changed, ours: deleted })).toEqual([]);
        });
    });

    describe("an element whose node one side changed and whose shape the other moved", () => {
        const shape = (id: string, x: number) => [
            `      <bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}">`,
            `        <dc:Bounds x="${x}" y="0" width="100" height="80" />`,
            "      </bpmndi:BPMNShape>",
        ];
        const drawn = (text: string, ax: number) =>
            text.replace(
                "</bpmn:definitions>",
                [
                    '    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">',
                    ...shape("A", ax),
                    ...shape("B", 200),
                    "    </bpmndi:BPMNPlane>",
                    "</bpmn:definitions>",
                ].join("\n"),
            );
        const twoTasks = (aChannel = "mail") => documentOf(task("A", aChannel), task("B"));
        const sides = {
            base: drawn(twoTasks(), 0),
            theirs: drawn(twoTasks(), 40),
            ours: drawn(twoTasks("sms"), 0),
        };

        it("names nothing where the merge holds both", () => {
            expect(misplaced(drawn(twoTasks("sms"), 40), sides)).toEqual([]);
        });

        it("names it where the merge lost the node's change", () => {
            expect(misplaced(drawn(twoTasks(), 40), sides)).toEqual(["A"]);
        });

        it("names it where the merge lost the shape's move", () => {
            expect(misplaced(drawn(twoTasks("sms"), 0), sides)).toEqual(["A"]);
        });
    });

    it("reads a renamed process by its base id, which its plane keeps", () => {
        const processOf = (id: string, tier: string) =>
            [
                '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="Definitions_1">',
                `  <bpmn:process id="${id}">`,
                "    <bpmn:extensionElements>",
                "      <camunda:properties>",
                '        <camunda:property name="owner" value="sales" />',
                `        <camunda:property name="tier" value="${tier}" />`,
                "      </camunda:properties>",
                "    </bpmn:extensionElements>",
                '    <bpmn:task id="A" />',
                "  </bpmn:process>",
                '  <bpmndi:BPMNDiagram id="Diagram_1">',
                `    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="${id}">`,
                '    <bpmndi:BPMNShape id="A_di" bpmnElement="A"><dc:Bounds x="0" y="0" width="100" height="80" /></bpmndi:BPMNShape>',
                "    </bpmndi:BPMNPlane>",
                "  </bpmndi:BPMNDiagram>",
                "</bpmn:definitions>",
                "",
            ].join("\n");
        const base = processOf("Process_1", "gold");
        const theirs = processOf("Process_Order", "gold");
        const ours = processOf("Process_1", "silver");
        const merge = mergeCrossingEdit({ base, theirs, ours });
        if (merge.kind !== "merged") throw new Error(`not merged: ${merge.kind}`);
        expect(merge.text).toBe(processOf("Process_Order", "silver"));

        expect(misplaced(merge.text, { base, theirs, ours })).toEqual([]);
    });
});

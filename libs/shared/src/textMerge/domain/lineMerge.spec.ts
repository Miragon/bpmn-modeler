import { describe, expect, it } from "vitest";

import {
    closingLineBreakHunks,
    diffHunks,
    lineChanges,
    lineMergeOf,
    mergeTextsByLine,
    patchText,
    withoutClosingLineBreaks,
} from "./lineMerge";

// Formatted as our modeler exports a model: one element or DI node per line.
const BASE = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" id="Definitions_Review" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_Review" isExecutable="true">
    <bpmn:userTask id="Task_Draft" name="Draft text" />
    <bpmn:userTask id="Task_Review" name="Review text" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_Review">
    <bpmndi:BPMNPlane id="BPMNPlane_Review" bpmnElement="Process_Review">
      <bpmndi:BPMNShape id="Task_Draft_di" bpmnElement="Task_Draft">
        <dc:Bounds x="160" y="80" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_Review_di" bpmnElement="Task_Review">
        <dc:Bounds x="320" y="80" width="100" height="80" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

function renamed(text: string, from: string, to: string): string {
    return text.replace(`name="${from}"`, `name="${to}"`);
}

function movedReview(text: string): string {
    return text.replace('<dc:Bounds x="320" y="80"', '<dc:Bounds x="320" y="240"');
}

function merged(
    base: string,
    current: string,
    next: string,
    options?: Parameters<typeof mergeTextsByLine>[3],
): string | undefined {
    const hunks = mergeTextsByLine(base, current, next, options);
    return hunks && patchText(current, hunks);
}

function numberedLines(count: number, label: (index: number) => string): string {
    return Array.from({ length: count }, (_, index) => label(index)).join("\n");
}

describe("mergeTextsByLine", () => {
    it("merges a local rename into a peer's rename of another element", () => {
        const local = renamed(BASE, "Review text", "Proofread text");
        const peer = renamed(BASE, "Draft text", "Write text");

        expect(merged(BASE, peer, local)).toBe(renamed(peer, "Review text", "Proofread text"));
    });

    it("merges a peer's move into a local rename of the same shape, lines apart", () => {
        const local = renamed(BASE, "Review text", "Proofread text");
        const peer = movedReview(BASE);

        expect(merged(BASE, peer, local)).toBe(renamed(peer, "Review text", "Proofread text"));
    });

    it("conflicts where both rename the same element", () => {
        const local = renamed(BASE, "Review text", "Review text [L]");
        const peer = renamed(BASE, "Review text", "Review text [P]");

        expect(mergeTextsByLine(BASE, peer, local)).toBeUndefined();
    });

    it("conflicts on changes of two attributes of one line", () => {
        const line = '<bpmn:task id="T" name="Check" asyncBefore="true" asyncAfter="false" />';
        const text = `<a>\n${line}\n</a>\n`;
        const peer = text.replace('name="Check"', 'name="Verify"');
        const local = text.replace('asyncAfter="false"', 'asyncAfter="true"');

        expect(mergeTextsByLine(text, peer, local)).toBeUndefined();
    });

    it("merges changes of the first line and another line, and conflicts on two of the first line", () => {
        expect(mergeTextsByLine("a\nb\nc", "A\nb\nc", "a\nb\nC")).toEqual([
            { at: 3, deleteCount: 2, insert: "\nC" },
        ]);
        expect(mergeTextsByLine("a\nb\nc", "A\nb\nc", "a2\nb\nc")).toBeUndefined();
    });

    it("conflicts on an insertion before the first line where the other changed it, though edges do not clash", () => {
        expect(mergeTextsByLine("\nxx", "\nx\na", "\na\nxx")).toBeUndefined();
    });

    it("conflicts on a change both made alike, unless it is to go in once", () => {
        const both = renamed(BASE, "Review text", "Proofread text");

        expect(mergeTextsByLine(BASE, both, both)).toBeUndefined();
        expect(merged(BASE, both, both, { sameOnce: true })).toBe(both);
    });

    describe("with a deletion both made alike going in once and a put-back clashing", () => {
        const options = { sameOnce: true, putBackClash: true } as const;
        const base = '<p>\n<t id="A"/>\n<t id="B"/>\n<t id="C"/>';
        const movedAndChanged = '<p>\n<t id="B"/>\n<t id="C"/>\n<s id="A"/>';
        const deleted = '<p>\n<t id="B"/>\n<t id="C"/>';

        it.each(["myers", "anchored"] as const)(
            "conflicts where the peer put the element back elsewhere, with %s",
            (alignment) => {
                expect(
                    lineMergeOf(base, movedAndChanged, deleted, { ...options, alignment }),
                ).toEqual({ kind: "sameLines" });
            },
        );

        it("conflicts where one of several deletions made alike is put back", () => {
            const fourBase = '<p>\n<t id="A"/>\n<t id="B"/>\n<t id="D"/>\n<t id="C"/>\n</p>';
            const peer = '<p>\n<t id="B"/>\n<t id="C"/>\n<s id="A"/>\n</p>';
            const local = '<p>\n<t id="B"/>\n<t id="C"/>\n</p>';

            expect(lineMergeOf(fourBase, peer, local, options)).toEqual({ kind: "sameLines" });
        });

        it.each(["myers", "anchored"] as const)(
            "conflicts in texts that start with a line break, with %s",
            (alignment) => {
                const [leadBase, leadMoved, leadDeleted] = [base, movedAndChanged, deleted].map(
                    (text) => `\n${text}`,
                );
                expect(
                    lineMergeOf(leadBase, leadMoved, leadDeleted, { ...options, alignment }),
                ).toEqual({ kind: "sameLines" });
            },
        );

        it("conflicts where the peer put the element back under another line it added", () => {
            const addedAbove = '<p>\n<t id="B"/>\n<t id="C"/>\n<t id="D"/>\n<s id="A"/>';

            expect(lineMergeOf(base, addedAbove, deleted, options)).toEqual({ kind: "sameLines" });
        });

        it("conflicts where the local edit put the element back elsewhere", () => {
            expect(lineMergeOf(base, deleted, movedAndChanged, options)).toEqual({
                kind: "sameLines",
            });
        });

        it("keeps the put-back without the clash, as designIQ does", () => {
            expect(merged(base, deleted, movedAndChanged, { sameOnce: true })).toBe(
                movedAndChanged,
            );
        });

        it("merges an element both moved alike", () => {
            expect(merged(base, movedAndChanged, movedAndChanged, options)).toBe(movedAndChanged);
        });

        it("merges the deletion beside a change of another element", () => {
            const changed = '<p>\n<t id="B"/>\n<t id="C" x="1"/>';

            expect(merged(base, deleted, changed, options)).toBe(changed);
        });

        describe("a comment both moved, the peer beside a change", () => {
            const moved = (comment: string) => ({
                base: `<p>\n<s>\n${comment}\n</s>\n<t id="C"/>\n</p>`,
                peer: `<p>\n<s>\n</s>\n<t id="C" x="1"/>\n${comment}\n</p>`,
                local: `<p>\n<s>\n</s>\n<t id="C"/>\n${comment}\n</p>`,
            });

            it.each(["<!-- retry 3 times -->", '<!-- <t id="C"/> -->'])(
                "conflicts rather than write %s twice",
                (comment) => {
                    const { base, peer, local } = moved(comment);
                    expect(lineMergeOf(base, peer, local, options)).toEqual({ kind: "sameLines" });
                },
            );

            it("writes it twice without the clash, as designIQ does", () => {
                const { base, peer, local } = moved("<!-- retry 3 times -->");
                expect(merged(base, peer, local, { sameOnce: true })).toBe(
                    '<p>\n<s>\n</s>\n<t id="C" x="1"/>\n<!-- retry 3 times -->\n<!-- retry 3 times -->\n</p>',
                );
            });
        });
    });

    it("lets an insertion at the edge of a peer's changed run merge, unless edges clash", () => {
        expect(mergeTextsByLine("a\nb\nc", "a\nB\nc", "a\nb\nx\nc")).toEqual([
            { at: 3, deleteCount: 0, insert: "\nx" },
        ]);
        expect(
            mergeTextsByLine("a\nb\nc", "a\nB\nc", "a\nb\nx\nc", { edgesClash: true }),
        ).toBeUndefined();
    });

    describe("with insertions and deletions slid down", () => {
        // The peer changes the header and appends a block after one that ends with the same closing line.
        const base = "<p>\n<h/>\n<e1>\n<w1/>\n</e>\n</p>";
        const appended = "<p>\n<H/>\n<e1>\n<w1/>\n</e>\n<e2>\n<w2/>\n</e>\n</p>";
        const labelled = "<p>\n<h/>\n<e1>\n<w1/>\n<label/>\n</e>\n</p>";
        const both = "<p>\n<H/>\n<e1>\n<w1/>\n<label/>\n</e>\n<e2>\n<w2/>\n</e>\n</p>";

        it("places a block appended at the end of a text after the closing line it repeats", () => {
            expect(merged(base, appended, labelled, { slideDown: true })).toBe(both);
        });

        it("records it inside the older block without the slide, as designIQ does", () => {
            expect(merged(base, appended, labelled)).toBe(
                "<p>\n<H/>\n<e1>\n<w1/>\n</e>\n<e2>\n<w2/>\n<label/>\n</e>\n</p>",
            );
        });

        it("slides past every line the block repeats", () => {
            const nested = "<p>\n<h/>\n<b1>\n<a>\n</a>\n</b>\n</p>";
            const peer = "<p>\n<H/>\n<b1>\n<a>\n</a>\n</b>\n<b2>\n<a>\n</a>\n</b>\n</p>";
            const local = "<p>\n<h/>\n<b1>\n<a>\n<x/>\n</a>\n</b>\n</p>";

            expect(merged(nested, peer, local, { slideDown: true })).toBe(
                "<p>\n<H/>\n<b1>\n<a>\n<x/>\n</a>\n</b>\n<b2>\n<a>\n</a>\n</b>\n</p>",
            );
        });

        it("deletes just the block where the diff starts its deletion at the closing line above", () => {
            const twoBlocks = "<p>\n<h/>\n<e1>\n</e>\n<e2>\n</e>\n</p>";
            const renamedHeader = "<p>\n<H/>\n<e1>\n</e>\n<e2>\n</e>\n</p>";
            // Beside the insertion, the diff deletes `</e>`, `<e2>`; the slide moves that down to `<e2>`, `</e>`.
            const insertedAndDeleted = "<p>\n<h/>\n<L/>\n<e1>\n</e>\n</p>";

            expect(merged(twoBlocks, renamedHeader, insertedAndDeleted, { slideDown: true })).toBe(
                "<p>\n<H/>\n<L/>\n<e1>\n</e>\n</p>",
            );
        });

        it("conflicts on an insertion into the last block the peer deleted", () => {
            const removed = "<p>\n<H/>\n<e1>\n<w1/>\n</e>\n</p>";
            const labelledLast = "<p>\n<h/>\n<e1>\n<w1/>\n</e>\n<e2>\n<w2/>\n<label/>\n</e>\n</p>";
            const lastTwo = "<p>\n<h/>\n<e1>\n<w1/>\n</e>\n<e2>\n<w2/>\n</e>\n</p>";

            expect(lineMergeOf(lastTwo, removed, labelledLast, { slideDown: true })).toEqual({
                kind: "sameLines",
            });
            expect(merged(lastTwo, removed, labelledLast)).toBe(
                "<p>\n<H/>\n<e1>\n<w1/>\n<label/>\n</e>\n</p>",
            );
        });
    });

    describe("with insertions at one point whose first lines are equal clashing", () => {
        const options = { sameOnce: true, slideDown: true, sameStartClash: true };

        it("conflicts on two insertions at one point that start alike", () => {
            const base = "<task>\n<incoming/>\n</task>";
            const peer =
                "<task>\n<extensionElements>\n<ioMapping/>\n</extensionElements>\n<incoming/>\n</task>";
            const local =
                "<task>\n<extensionElements>\n<taskDefinition/>\n</extensionElements>\n<incoming/>\n</task>";

            expect(lineMergeOf(base, peer, local, options)).toEqual({ kind: "sameLines" });
            expect(merged(base, peer, local)).toBe(
                "<task>\n<extensionElements>\n<ioMapping/>\n</extensionElements>\n<extensionElements>\n<taskDefinition/>\n</extensionElements>\n<incoming/>\n</task>",
            );
        });

        it("merges two insertions at one point that start differently, the peer's first", () => {
            expect(merged("a\nz", "a\nb\nz", "a\nc\nz", options)).toBe("a\nb\nc\nz");
        });

        it("merges two blocks appended after one closing line, as it slides each past it", () => {
            // Each side also changed a line above, so neither diff aligns its block from the front.
            const base = "<p>\n<h/>\n<g/>\n<e1>\n</e>\n</p>";
            const peer = "<p>\n<H/>\n<g/>\n<e1>\n</e>\n<e2>\n</e>\n</p>";
            const local = "<p>\n<h/>\n<G/>\n<e1>\n</e>\n<e3>\n</e>\n</p>";

            expect(merged(base, peer, local, options)).toBe(
                "<p>\n<H/>\n<G/>\n<e1>\n</e>\n<e2>\n</e>\n<e3>\n</e>\n</p>",
            );
            expect(merged(base, peer, local, { sameOnce: true, sameStartClash: true })).toBe(
                "<p>\n<H/>\n<G/>\n<e1>\n</e>\n<e2>\n</e>\n<e3>\n</e>\n</p>",
            );
        });

        it("takes an insertion once that the peer's insertion at the same point starts with", () => {
            expect(merged("a\nz", "a\nx\ny\nz", "a\nx\nz", options)).toBe("a\nx\ny\nz");
            expect(merged("a\nz", "a\nx\ny\nz", "a\nx\nz")).toBe("a\nx\ny\nx\nz");
        });

        it("takes the rest of an insertion that starts with the peer's at the same point", () => {
            expect(merged("a\nz", "a\nx\nz", "a\nx\ny\nz", options)).toBe("a\nx\ny\nz");
            expect(merged("a\nz", "a\nx\nz", "a\nx\ny\nz")).toBe("a\nx\nx\ny\nz");
        });
    });

    describe("with texts over lines read as one value", () => {
        const SCRIPT = "<task>\n<script>a = 1\nb = 2\nc = 3\nd = 4</script>\n</task>\n<task2/>";
        // The script's lines, as a reader of the base's lines without their breaks finds them.
        const texts = (lines: readonly string[]) => {
            expect(lines).toEqual(SCRIPT.split("\n"));
            return [[1, 4]] as [number, number][];
        };
        const options = { sameOnce: true, slideDown: true, oneValueTexts: texts };
        const edited = (...changes: [string, string][]) =>
            changes.reduce((text, [from, to]) => text.replace(from, to), SCRIPT);

        it.each(["myers", "anchored"] as const)(
            "conflicts where each side changed another line of one text (%s)",
            (alignment) => {
                const peer = edited(["c = 3", "c = 30"]);
                const local = edited(["b = 2", "b = 20"]);

                expect(lineMergeOf(SCRIPT, peer, local, { ...options, alignment })).toEqual({
                    kind: "sameLines",
                });
                expect(merged(SCRIPT, peer, local)).toBe(
                    edited(["b = 2", "b = 20"], ["c = 3", "c = 30"]),
                );
            },
        );

        it.each<[string, [string, string][], [string, string][], [string, string][]]>([
            [
                "the local edit holds the peer's",
                [["b = 2", "b = 20"]],
                [
                    ["b = 2", "b = 20"],
                    ["d = 4", "d = 40"],
                ],
                [
                    ["b = 2", "b = 20"],
                    ["d = 4", "d = 40"],
                ],
            ],
            [
                "the peer's edit holds the local one",
                [
                    ["b = 2", "b = 20"],
                    ["d = 4", "d = 40"],
                ],
                [["b = 2", "b = 20"]],
                [
                    ["b = 2", "b = 20"],
                    ["d = 4", "d = 40"],
                ],
            ],
            [
                "both made it alike beside another change",
                [["b = 2", "b = 20"]],
                [
                    ["b = 2", "b = 20"],
                    ["<task2/>", '<task2 a="1"/>'],
                ],
                [
                    ["b = 2", "b = 20"],
                    ["<task2/>", '<task2 a="1"/>'],
                ],
            ],
            [
                "only the local side changed it",
                [["<task2/>", '<task2 a="1"/>']],
                [["b = 2", "b = 20"]],
                [
                    ["b = 2", "b = 20"],
                    ["<task2/>", '<task2 a="1"/>'],
                ],
            ],
        ])("merges a text where %s", (_case, peerChanges, localChanges, mergedChanges) => {
            expect(merged(SCRIPT, edited(...peerChanges), edited(...localChanges), options)).toBe(
                edited(...mergedChanges),
            );
        });

        describe.each(["myers", "anchored"] as const)(
            "where both insert at one point of a text (%s)",
            (alignment) => {
                const crossing = { ...options, sameStartClash: true, alignment };
                const inserted = (...lines: string[]): [string, string] => [
                    "b = 2",
                    ["b = 2", ...lines].join("\n"),
                ];

                it("conflicts where the peer's insertion starts with the local one and the local edit changed another line", () => {
                    expect(
                        lineMergeOf(
                            SCRIPT,
                            edited(inserted("x", "y")),
                            edited(inserted("x"), ["d = 4", "d = 40"]),
                            crossing,
                        ),
                    ).toEqual({ kind: "sameLines" });
                });

                it.each<[string, [string, string][], [string, string][]]>([
                    [
                        "the local insertion starts with the peer's",
                        [inserted("x")],
                        [inserted("x", "y")],
                    ],
                    [
                        "the local edit holds the peer's insertion and changes another line",
                        [inserted("x")],
                        [inserted("x", "y"), ["d = 4", "d = 40"]],
                    ],
                ])("takes the local text where %s", (_case, peerChanges, localChanges) => {
                    expect(
                        merged(SCRIPT, edited(...peerChanges), edited(...localChanges), crossing),
                    ).toBe(edited(...localChanges));
                });

                it("keeps the peer's text where its insertion starts with the local one", () => {
                    const peer = edited(inserted("x", "y"));
                    expect(merged(SCRIPT, peer, edited(inserted("x")), crossing)).toBe(peer);
                });
            },
        );

        it("merges changes of two texts, one by each side", () => {
            const two = `${SCRIPT}\n<script>x\ny</script>`;
            const twoTexts = () =>
                [
                    [1, 4],
                    [7, 8],
                ] as [number, number][];
            expect(
                merged(two, two.replace("x\n", "X\n"), two.replace("b = 2", "b = 20"), {
                    ...options,
                    oneValueTexts: twoTexts,
                }),
            ).toBe(two.replace("x\n", "X\n").replace("b = 2", "b = 20"));
        });
    });

    it("merges a local edit up to 1000 line edits and refuses one past them", () => {
        const base = numberedLines(2000, (index) => `line ${index}`);
        const peer = base.replace("line 1999", "peer line 1999");
        const changedFrom = (count: number) =>
            numberedLines(2000, (index) =>
                index >= 100 && index < 100 + count ? `local line ${index}` : `line ${index}`,
            );

        // A changed line costs a deletion and an insertion.
        const atBound = changedFrom(500);
        expect(merged(base, peer, atBound)).toBe(atBound.replace("line 1999", "peer line 1999"));
        expect(mergeTextsByLine(base, peer, changedFrom(501))).toBeUndefined();
    });

    it("refuses when the changes that arrived meanwhile pass the line bound", () => {
        const base = numberedLines(2000, (index) => `line ${index}`);
        const peer = numberedLines(2000, (index) =>
            index < 501 ? `peer line ${index}` : `line ${index}`,
        );
        const local = base.replace("line 1999", "local line 1999");

        expect(mergeTextsByLine(base, peer, local)).toBeUndefined();
    });

    it("tells a change of the same lines apart from a change past the line bound", () => {
        const long = numberedLines(2000, (index) => `line ${index}`);
        const pastBound = numberedLines(2000, (index) =>
            index < 501 ? `changed ${index}` : `line ${index}`,
        );

        expect(lineMergeOf("a\nb\nc", "a\nB\nc", "a\nb2\nc")).toEqual({ kind: "sameLines" });
        expect(lineMergeOf(long, pastBound, long.replace("line 1999", "x"))).toEqual({
            kind: "lineBound",
        });
        expect(lineMergeOf(long, long.replace("line 0", "x"), pastBound)).toEqual({
            kind: "lineBound",
        });
        expect(lineMergeOf("a\nb\nc", "A\nb\nc", "a\nb\nC")).toEqual({
            kind: "merged",
            hunks: [{ at: 3, deleteCount: 2, insert: "\nC" }],
        });
    });

    it("keeps Windows line breaks where both edit different lines", () => {
        const base = "a\r\nb\r\nc\r\nd\r\n";
        const peer = "A\r\nb\r\nc\r\nd\r\n";
        const local = "a\r\nb\r\nc\r\nD\r\n";

        expect(merged(base, peer, local)).toBe("A\r\nb\r\nc\r\nD\r\n");
    });

    it("takes the local edit's closing line breaks where the peer left them as they were", () => {
        const peer = renamed(BASE, "Draft text", "Write text");
        const local = renamed(BASE, "Review text", "Proofread text").trimEnd();

        expect(merged(BASE, peer, local)).toBe(
            renamed(peer, "Review text", "Proofread text").trimEnd(),
        );
    });

    it("keeps the peer's closing line breaks where the peer changed them", () => {
        const peer = `${renamed(BASE, "Draft text", "Write text")}\n`;
        const local = renamed(BASE, "Review text", "Proofread text").trimEnd();

        expect(merged(BASE, peer, local)).toBe(renamed(peer, "Review text", "Proofread text"));
    });
});

describe("closingLineBreakHunks", () => {
    it("follows the local edit's closing line breaks, at the end of the current text", () => {
        expect(closingLineBreakHunks("a\n", "ab\n", "a\r\n")).toEqual([
            { at: 2, deleteCount: 0, insert: "\r" },
        ]);
    });

    it("keeps the current text's closing line breaks where they changed", () => {
        expect(closingLineBreakHunks("a\n", "a\n\n", "a")).toEqual([]);
    });
});

describe("withoutClosingLineBreaks", () => {
    it("drops every closing line break, Windows ones too, and keeps those between lines", () => {
        expect(withoutClosingLineBreaks("a\r\nb\n\r\n")).toBe("a\r\nb");
        expect(withoutClosingLineBreaks("\n\n")).toBe("");
    });
});

describe("lineChanges", () => {
    it("lists each changed run of lines, counted from 1", () => {
        const peer = movedReview(renamed(BASE, "Draft text", "Write text"));

        expect(lineChanges(BASE, peer)).toEqual([
            {
                line: 4,
                removed: ['    <bpmn:userTask id="Task_Draft" name="Draft text" />'],
                added: ['    <bpmn:userTask id="Task_Draft" name="Write text" />'],
            },
            {
                line: 13,
                removed: ['        <dc:Bounds x="320" y="80" width="100" height="80" />'],
                added: ['        <dc:Bounds x="320" y="240" width="100" height="80" />'],
            },
        ]);
    });

    it("gives up past the line bound", () => {
        const base = numberedLines(600, (index) => `line ${index}`);
        const next = numberedLines(600, (index) => `other ${index}`);

        expect(lineChanges(base, next)).toBeUndefined();
    });
});

describe("diffHunks", () => {
    it("writes a change of the closing line break apart from the changed middle", () => {
        expect(diffHunks("a\nb", "a\nB\n")).toEqual([
            { at: 3, deleteCount: 0, insert: "\n" },
            { at: 2, deleteCount: 1, insert: "B" },
        ]);
    });

    it("writes one hunk where the closing line breaks stay", () => {
        expect(diffHunks("a\nb\n", "a\nB\n")).toEqual([{ at: 2, deleteCount: 1, insert: "B" }]);
        expect(diffHunks("a\n", "a\n")).toEqual([]);
    });
});

// Three tasks alike but for id and name, as copy and paste leaves them.
const twin = (id: string, name: string, channel = "mail", type = "serviceTask") =>
    [
        `<bpmn:${type} id="${id}" name="${name}" camunda:type="external" camunda:topic="send-mail">`,
        "  <bpmn:extensionElements>",
        "    <camunda:properties>",
        `      <camunda:property name="channel" value="${channel}" />`,
        "    </camunda:properties>",
        "  </bpmn:extensionElements>",
        `</bpmn:${type}>`,
    ].join("\n");

const twins = (...blocks: string[]) =>
    ['<bpmn:process id="P">', ...blocks, "</bpmn:process>"].join("\n");

const OFFER = twin("A", "Send offer");
const REMINDER = twin("B", "Send reminder");
const INVOICE = twin("C", "Send invoice");

describe("the anchored alignment", () => {
    const crossing = { sameOnce: true, slideDown: true, sameStartClash: true } as const;
    const anchored = { ...crossing, alignment: "anchored" } as const;

    it("keeps a change of a twin in that twin where the peer moved another twin past it", () => {
        const base = twins(OFFER, REMINDER, INVOICE);
        const peer = twins(OFFER, INVOICE, REMINDER);
        const local = twins(OFFER, REMINDER, twin("C", "Send invoice", "sms"));

        expect(merged(base, peer, local, anchored)).toBe(
            twins(OFFER, twin("C", "Send invoice", "sms"), REMINDER),
        );
    });

    it("keeps a peer's change of a twin in that twin where the local edit moved another past it", () => {
        const base = twins(OFFER, REMINDER, INVOICE);
        const peer = twins(OFFER, REMINDER, twin("C", "Send invoice", "sms"));
        const local = twins(OFFER, INVOICE, twin("B", "Send reminder", "mail", "sendTask"));

        expect(merged(base, peer, local, anchored)).toBe(
            twins(
                OFFER,
                twin("C", "Send invoice", "sms"),
                twin("B", "Send reminder", "mail", "sendTask"),
            ),
        );
    });

    it("stays off unless asked: Myers puts that change into the moved twin", () => {
        const base = twins(OFFER, REMINDER, INVOICE);
        const peer = twins(OFFER, INVOICE, REMINDER);
        const local = twins(OFFER, REMINDER, twin("C", "Send invoice", "sms"));
        const intoMovedTwin = twins(OFFER, INVOICE, twin("B", "Send reminder", "sms"));

        expect(merged(base, peer, local, crossing)).toBe(intoMovedTwin);
        expect(merged(base, peer, local, { ...crossing, alignment: "myers" })).toBe(intoMovedTwin);
    });

    it("merges as Myers does where no line carries an id", () => {
        const base = numberedLines(30, (index) => `line ${index % 7}`);
        const peer = base.replace("line 3", "peer line");
        const local = `${base}\nline 1\nline 2`.replace("line 5", "local line");

        expect(lineMergeOf(base, peer, local, anchored)).toEqual(
            lineMergeOf(base, peer, local, crossing),
        );
    });

    it("rebuilds the other text from a one-sided change, whatever order the anchors stand in", () => {
        const texts = [
            twins(OFFER, REMINDER, INVOICE),
            twins(INVOICE, REMINDER, OFFER),
            twins(REMINDER, twin("A", "Send offer", "fax"), INVOICE),
            twins(OFFER, twin("B", "Send reminder", "sms", "sendTask"), INVOICE),
            twins(INVOICE),
            twins(OFFER, INVOICE, REMINDER, twin("D", "Send letter")),
            "",
        ];
        for (const from of texts) {
            for (const to of texts) {
                expect(merged(from, from, to, anchored)).toBe(to);
                expect(merged(from, to, from, anchored)).toBe(to);
            }
        }
    });

    it("refuses past the line bound summed over the lines between anchors", () => {
        const kept = (index: number) =>
            index % 100 === 0 ? `<x id="anchor${index}">` : `line ${index}`;
        const base = numberedLines(2000, kept);
        // Each gap keeps its first line: 499 changed lines cost 998 edits, 501 cost 1002.
        const changedFrom = (count: number) => {
            let left = count;
            return numberedLines(2000, (index) => {
                if (index % 100 < 2 || left === 0) return kept(index);
                left--;
                return `local line ${index}`;
            });
        };

        expect(lineMergeOf(base, base, changedFrom(499), anchored).kind).toBe("merged");
        expect(lineMergeOf(base, base, changedFrom(501), anchored)).toEqual({ kind: "lineBound" });
    });

    it("keeps a change of each of two twins that stayed in place", () => {
        const base = twins(OFFER, REMINDER, INVOICE);
        const peer = twins(twin("A", "Send offer", "fax"), REMINDER, INVOICE);
        const local = twins(OFFER, REMINDER, twin("C", "Send invoice", "sms"));

        expect(merged(base, peer, local, anchored)).toBe(
            twins(twin("A", "Send offer", "fax"), REMINDER, twin("C", "Send invoice", "sms")),
        );
    });

    it("anchors an id line read after a line without one", () => {
        const noted = (block: string) => {
            const [opening, ...rest] = block.split("\n");
            return [
                opening,
                "  <bpmn:documentation>Remind twice</bpmn:documentation>",
                ...rest,
            ].join("\n");
        };
        const base = twins(OFFER, noted(REMINDER), INVOICE);
        const peer = twins(OFFER, INVOICE, noted(REMINDER));
        const local = twins(OFFER, noted(REMINDER), twin("C", "Send invoice", "sms"));

        expect(merged(base, peer, local, anchored)).toBe(
            twins(OFFER, twin("C", "Send invoice", "sms"), noted(REMINDER)),
        );
    });
});

describe("patchText", () => {
    it("applies the hunks in the order given, last first", () => {
        expect(
            patchText("a\nb\nc", [
                { at: 4, deleteCount: 1, insert: "C" },
                { at: 0, deleteCount: 1, insert: "A" },
            ]),
        ).toBe("A\nb\nC");
    });
});

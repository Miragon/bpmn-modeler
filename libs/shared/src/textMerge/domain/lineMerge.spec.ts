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

    it("lets an insertion at the edge of a peer's changed run merge, unless edges clash", () => {
        expect(mergeTextsByLine("a\nb\nc", "a\nB\nc", "a\nb\nx\nc")).toEqual([
            { at: 3, deleteCount: 0, insert: "\nx" },
        ]);
        expect(
            mergeTextsByLine("a\nb\nc", "a\nB\nc", "a\nb\nx\nc", { edgesClash: true }),
        ).toBeUndefined();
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

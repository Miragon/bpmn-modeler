import { describe, expect, it } from "vitest";

import {
    bpmnElementIdsChangedBetween,
    elementsMisplacedByMerge,
    lineOwnership,
} from "./bpmnElementBlocks";
import { mergeCrossingEdit } from "./crossingEdit";
import { elementKeyedMerge } from "./elementKeyedMerge";
import { elementNodeTree, textRanges } from "./elementNodes";
import { lineMergeOf, patchText } from "./lineMerge";
import { routeLines } from "./routeDrawing";
import { textReading } from "./textReading";
import { xmlTags } from "./xmlTags";

/**
 * The regression net of the lexical reading (`textReading`): every reader
 * of a text's structure must read a comment's, a CDATA section's or a
 * processing instruction's content as text. Written over with the same
 * characters minus markup (`neutral`), a text must read alike, and each pair
 * of edits must merge alike on the line merge, the element merge and the
 * gate's element rule. This spec's own scan finds the sections, apart from
 * the readers'.
 */

const SECTION_ENDS = [
    ["<!--", "-->"],
    ["<![CDATA[", "]]>"],
    ["<?", "?>"],
] as const;

/** Each section's content, its delimiters apart, in one forward scan; the XML declaration is not one. */
function sectionContents(text: string): [number, number][] {
    const contents: [number, number][] = [];
    for (let at = text.indexOf("<"); at >= 0; at = text.indexOf("<", at + 1)) {
        const ends = SECTION_ENDS.find(([open]) => text.startsWith(open, at));
        if (!ends) continue;
        const close = text.indexOf(ends[1], at + ends[0].length);
        if (close < 0) break;
        if (!text.startsWith("<?xml ", at)) contents.push([at + ends[0].length, close]);
        at = close + ends[1].length - 1;
    }
    return contents;
}

const NEUTRAL: Readonly<Record<string, string>> = { "<": "\u2039", ">": "\u203a", "=": "\u2248" };

/** `text` with no markup character inside a section: what every reader must read it as. */
function neutral(text: string): string {
    let out = "";
    let at = 0;
    for (const [start, end] of sectionContents(text)) {
        out += text.slice(at, start) + text.slice(start, end).replace(/[<>=]/g, (c) => NEUTRAL[c]);
        at = end;
    }
    return out + text.slice(at);
}

const shape = (id: string, x: number) => [
    `      <bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}">`,
    `        <dc:Bounds x="${x}" y="80" width="100" height="80" />`,
    "      </bpmndi:BPMNShape>",
];

// Two service tasks of one job type: every line but the first is the same.
const twin = (id: string) => [
    `    <bpmn:serviceTask id="${id}" camunda:topic="mail">`,
    "      <bpmn:extensionElements>",
    '        <camunda:property name="channel" value="mail" />',
    "      </bpmn:extensionElements>",
    "    </bpmn:serviceTask>",
];

const PLAIN = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">',
    '  <bpmn:process id="Process_1" isExecutable="true">',
    '    <bpmn:startEvent id="Start_1" name="Start" />',
    '    <bpmn:scriptTask id="Task_C" name="Calc" scriptFormat="groovy">',
    "      <bpmn:script>if (a &lt; b) {",
    "  n = 1",
    "}</bpmn:script>",
    "    </bpmn:scriptTask>",
    ...twin("Twin_1"),
    ...twin("Twin_2"),
    '    <bpmn:task id="Task_B" name="Pack" />',
    '    <bpmn:task id="Task_D" name="Ship">',
    "      <bpmn:documentation>Ship it</bpmn:documentation>",
    "    </bpmn:task>",
    "  </bpmn:process>",
    '  <bpmndi:BPMNDiagram id="BPMNDiagram_1">',
    '    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">',
    ...shape("Start_1", 100),
    ...shape("Task_C", 200),
    ...shape("Task_B", 300),
    ...shape("Task_D", 400),
    "    </bpmndi:BPMNPlane>",
    "  </bpmndi:BPMNDiagram>",
    "</bpmn:definitions>",
    "",
].join("\n");

/** Where a kind of section goes into the plain text: the replaced part and what replaces it. */
const VARIANTS: Readonly<Record<string, readonly [string, string]>> = {
    "a CDATA script with a tag-like line": [
        "<bpmn:script>if (a &lt; b) {\n  n = 1\n}",
        "<bpmn:script><![CDATA[if (a < b) {\n  out = '<x>'\n  n = 1\n}]]>",
    ],
    "a CDATA script with a close and an id on a line": [
        "<bpmn:script>if (a &lt; b) {\n  n = 1\n}",
        '<bpmn:script><![CDATA[if (a < b) {\n  </y>\n  ref = \'<bpmn:task id="Task_B" name="Old" />\'\n  n = 1\n}]]>',
    ],
    "a comment over lines with a task and a close": [
        '    <bpmn:startEvent id="Start_1"',
        '    <!-- was <bpmn:task id="Task_A" name="Check">\n    </bpmn:process> -->\n    <bpmn:startEvent id="Start_1"',
    ],
    "a comment after a start tag on its line": [
        '<bpmn:task id="Task_B" name="Pack" />',
        '<bpmn:task id="Task_B" name="Pack" /> <!-- <bpmn:task id="Task_Q"> -->',
    ],
    "a comment over lines inside an element": [
        "      <bpmn:documentation>Ship it</bpmn:documentation>\n",
        '      <bpmn:documentation>Ship it</bpmn:documentation>\n      <!--\n      <bpmn:documentation>old</bpmn:documentation>\n      <waypoint x="1" y="2" />\n      -->\n',
    ],
    "a comment over lines in the plane": [
        '    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">\n',
        '    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">\n      <!-- <bpmndi:BPMNShape id="Task_A_di" bpmnElement="Task_A">\n        <dc:Bounds x="0" y="0" width="1" height="1" />\n      </bpmndi:BPMNShape> -->\n',
    ],
    "a comment over lines with closes before the twins": [
        '    <bpmn:serviceTask id="Twin_1"',
        '    <!-- <bpmn:serviceTask id="Twin_0">\n      </bpmn:extensionElements>\n    </bpmn:serviceTask> -->\n    <bpmn:serviceTask id="Twin_1"',
    ],
    "a comment over lines with a close in each twin": [
        '<bpmn:serviceTask id="Twin_1" camunda:topic="mail">\n      <bpmn:extensionElements>\n',
        '<bpmn:serviceTask id="Twin_1" camunda:topic="mail">\n      <!-- was\n    </bpmn:serviceTask> -->\n      <bpmn:extensionElements>\n',
    ],
    "a processing instruction holding a tag": [
        '    <bpmn:task id="Task_B"',
        '    <?probe <bpmn:task id="Task_P" name="pi"> ?>\n    <bpmn:task id="Task_B"',
    ],
    "a processing instruction holding a comment opener": [
        '    <bpmn:task id="Task_B"',
        '    <?probe <!-- ?>\n    <bpmn:task id="Task_B" name="x" /> -->\n    <bpmn:task id="Task_B"',
    ],
};

const textOf = (variant: string) => {
    const [from, to] = VARIANTS[variant];
    if (!PLAIN.includes(from)) throw new Error(`${variant}: no ${from}`);
    return PLAIN.replace(from, to);
};

const tagNames = (text: string) =>
    [...xmlTags(text)].map((tag) => `${tag.closing ? "/" : ""}${tag.localName}`);

const treeSizes = (text: string) => {
    const tree = elementNodeTree(text);
    return tree ? [...tree.nodes].map(([key, own]) => `${key}:${own.length}`) : "unreadable";
};

const READERS: Readonly<Record<string, (text: string) => unknown>> = {
    "xmlTags of the text": tagNames,
    "xmlTags of each line as read": (text) => textReading(text).read.map(tagNames),
    "the ids on each line": (text) => {
        const reading = textReading(text);
        return reading.lines.map((_line, at) => reading.idsOn(at));
    },
    "textRanges of the lines as read": (text) => textRanges(textReading(text).read),
    "routeLines": (text) => routeLines(text).split("\n").filter(Boolean).length,
    "elementNodeTree": treeSizes,
    "the gate's owner of each line": (text) => lineOwnership(text).owners,
    "the elements changed from the plain text": (text) => bpmnElementIdsChangedBetween(PLAIN, text),
};

const PROBES = Object.keys(VARIANTS).flatMap((variant) =>
    Object.keys(READERS).map((reader) => [reader, variant] as const),
);

describe("each reader of a text's structure", () => {
    it.each(PROBES)("%s reads %s as its neutral twin", (reader, variant) => {
        const text = textOf(variant);
        const read = READERS[reader];
        const twin = neutral(text);
        expect(twin).not.toBe(text);
        expect(read(text)).toEqual(read(twin));
    });
});

/** One edit as the replacement of a text's first part, or the edited text where it applies. */
type Edit = readonly [from: string, to: string] | ((text: string) => string | undefined);

/** `from` replaced by `to` where it stands inside a section. */
const inSection =
    (from: string, to: string): Edit =>
    (text) => {
        const sections = sectionContents(text);
        for (let at = text.indexOf(from); at >= 0; at = text.indexOf(from, at + 1)) {
            if (sections.some(([start, end]) => at >= start && at < end)) {
                return text.slice(0, at) + to + text.slice(at + from.length);
            }
        }
        return undefined;
    };

const moveTwin: Edit = (text) => {
    const block = `${twin("Twin_1").join("\n")}\n`;
    const after = `${twin("Twin_2").join("\n")}\n`;
    return text.replace(block, "").replace(after, `${after}${block}`);
};

const EDITS: Readonly<Record<string, Edit>> = {
    "rename Start_1": ['id="Start_1" name="Start"', 'id="Start_1" name="Begin"'],
    "rename Task_C": ['name="Calc"', 'name="Compute"'],
    "script line 1": ["if (a ", "if (c "],
    "script line n": ["  n = 1", "  n = 2"],
    "rename Task_B": ['name="Pack"', 'name="Wrap"'],
    "rename Task_D": ['name="Ship"', 'name="Post"'],
    "documentation of Task_D": [">Ship it<", ">Ship now<"],
    "move Task_B": ['x="300" y="80"', 'x="320" y="80"'],
    "move Task_D": ['x="400" y="80"', 'x="420" y="90"'],
    "move Twin_1 after Twin_2": moveTwin,
    "channel of Twin_2": [
        'id="Twin_2" camunda:topic="mail">\n      <bpmn:extensionElements>\n        <camunda:property name="channel" value="mail"',
        'id="Twin_2" camunda:topic="mail">\n      <bpmn:extensionElements>\n        <camunda:property name="channel" value="sms"',
    ],
    "tag in a section": inSection('id="Task_', 'id="Task_X'),
    "close in a section": inSection("</", "</z"),
};

function applied(text: string, name: string): string | undefined {
    const edit = EDITS[name];
    if (typeof edit === "function") return edit(text);
    const [from, to] = edit;
    return text.includes(from) ? text.replace(from, to) : undefined;
}

const outcomeOf = (base: string, ours: string, theirs: string) => {
    const merge = mergeCrossingEdit({ base, ours, theirs });
    return merge.kind === "merged" ? `merged ${neutral(merge.text)}` : merge.kind;
};

const elementOutcomeOf = (base: string, ours: string, theirs: string) => {
    const merge = elementKeyedMerge({ base, ours, theirs });
    return merge.kind === "merged" ? `merged ${neutral(merge.text)}` : merge.reason;
};

// The line merge without anchors, which puts a change into a twin, for the gate to judge.
const gateRuleOf = (base: string, ours: string, theirs: string) => {
    const merge = lineMergeOf(base, theirs, ours, { sameOnce: true, slideDown: true });
    if (merge.kind !== "merged") return merge.kind;
    return elementsMisplacedByMerge(patchText(theirs, merge.hunks), { base, ours, theirs }).join(
        ",",
    );
};

const brief = (outcome: string) => (outcome.startsWith("merged") ? "merged" : outcome);

describe("a crossing merge of two edits", () => {
    it.each(Object.keys(VARIANTS))("of a text with %s merges as on its neutral twin", (variant) => {
        const base = textOf(variant);
        const differ: string[] = [];
        for (const ourEdit of Object.keys(EDITS)) {
            for (const theirEdit of Object.keys(EDITS)) {
                const ours = applied(base, ourEdit);
                const theirs = applied(base, theirEdit);
                if (ours === undefined || theirs === undefined) continue;
                const twins = [base, ours, theirs].map(neutral) as [string, string, string];
                for (const [path, merge] of [
                    ["crossing", outcomeOf],
                    ["element", elementOutcomeOf],
                    ["gate rule", gateRuleOf],
                ] as const) {
                    const [read, onTwins] = [merge(base, ours, theirs), merge(...twins)];
                    if (read !== onTwins) {
                        differ.push(
                            `${path}: ${ourEdit} × ${theirEdit}: ${brief(read)} / ${brief(onTwins)}`,
                        );
                    }
                }
            }
        }
        expect(differ).toEqual([]);
    });
});

const docOf = (process: readonly string[]) =>
    [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" id="Definitions_1">',
        '  <bpmn:process id="Process_1" isExecutable="true">',
        ...process.map((line) => `    ${line}`),
        "  </bpmn:process>",
        "</bpmn:definitions>",
        "",
    ].join("\n");

const scriptAfter = (before: string, a: string, c: string) =>
    docOf([
        before,
        '<bpmn:scriptTask id="S" scriptFormat="groovy">',
        `  <bpmn:script>${a}`,
        "b = 2",
        `${c}</bpmn:script>`,
        "</bpmn:scriptTask>",
    ]);

const serviceTwin = (id: string, channel = "mail") => [
    `<bpmn:serviceTask id="${id}" name="Send ${id}" camunda:type="external" camunda:topic="send-mail">`,
    "  <bpmn:extensionElements>",
    "    <camunda:properties>",
    `      <camunda:property name="channel" value="${channel}" />`,
    "    </camunda:properties>",
    "  </bpmn:extensionElements>",
    "</bpmn:serviceTask>",
];

describe("a crossing merge reads sections where the parser does", () => {
    it.each([
        ["a comment closed at once", '<bpmn:task id="T0" />\n    <!--->'],
        ["a short comment closed at once", '<bpmn:task id="T0" />\n    <!-->'],
        ["a processing instruction closed at once", '<bpmn:task id="T0" />\n    <?>'],
        ["a comment opener in a quoted value", '<bpmn:task id="T0" name="a &lt; b <!-- c" />'],
        ["a processing instruction opener in a quoted value", '<bpmn:task id="T0" name="x <?y" />'],
        ["a CDATA opener in a quoted value", '<bpmn:task id="T0" name="x <![CDATA[y" />'],
        ["a comment opener in a single-quoted value", "<bpmn:task id='T0' name='a <!-- c' />"],
    ])("refuses two edits of a script after %s", (_rule, before) => {
        const merge = mergeCrossingEdit({
            base: scriptAfter(before, "a = 1", "c = 3"),
            theirs: scriptAfter(before, "a = 1", "c = 30"),
            ours: scriptAfter(before, "a = 10", "c = 3"),
        });

        expect(merge.kind).toBe("sameLines");
    });

    it("keeps each edit in its twin after a comment closed at once, and the gate admits it", () => {
        const before = '<bpmn:task id="T0" /><!--->';
        const sides = {
            base: docOf([before, ...serviceTwin("A"), ...serviceTwin("B"), ...serviceTwin("C")]),
            theirs: docOf([before, ...serviceTwin("A"), ...serviceTwin("C"), ...serviceTwin("B")]),
            ours: docOf([
                before,
                ...serviceTwin("A"),
                ...serviceTwin("B"),
                ...serviceTwin("C", "sms"),
            ]),
        };
        const merge = mergeCrossingEdit(sides);

        expect(merge.kind === "merged" && elementsMisplacedByMerge(merge.text, sides)).toEqual([]);

        expect(merge).toMatchObject({
            kind: "merged",
            text: docOf([
                before,
                ...serviceTwin("A"),
                ...serviceTwin("C", "sms"),
                ...serviceTwin("B"),
            ]),
        });
    });

    it("refuses where a quoted value holds a comment opener the line readers cannot read past", () => {
        const before = '<bpmn:task id="T0" name="a &lt;!-- b <!-- c" />';
        const merge = mergeCrossingEdit({
            base: docOf([before, ...serviceTwin("A"), ...serviceTwin("B"), ...serviceTwin("C")]),
            theirs: docOf([before, ...serviceTwin("A"), ...serviceTwin("C"), ...serviceTwin("B")]),
            ours: docOf([
                before,
                ...serviceTwin("A"),
                ...serviceTwin("B"),
                ...serviceTwin("C", "sms"),
            ]),
        });

        expect(merge.kind).toBe("sameLines");
    });
});

describe("a crossing merge beside markup the tree reads coarser than the gate", () => {
    const shape = (element: string, x: number, withId = true) => [
        `<bpmndi:BPMNShape${withId ? ` id="${element}_di"` : ""} bpmnElement="${element}">`,
        `  <dc:Bounds x="${x}" y="80" width="100" height="80" />`,
        "</bpmndi:BPMNShape>",
    ];
    const taskB = (name: string, async: boolean) =>
        `<bpmn:task id="B" name="${name}" camunda:asyncBefore="${async}" />`;

    it.each<[string, readonly string[]]>([
        ["a self-closing task over two lines", ['<bpmn:task id="A"', '    name="a" />']],
        ["a task with a quoted value over two lines", ['<bpmn:task id="A" name="a', 'b" />']],
        ["a shape without an id", ['<bpmn:task id="A" name="a" />', ...shape("A", 100, false)]],
    ])("merges two edits of another task's line by element after %s", (_rule, before) => {
        const sides = {
            base: docOf([...before, taskB("b", false)]),
            theirs: docOf([...before, taskB("bb", false)]),
            ours: docOf([...before, taskB("b", true)]),
        };
        const merge = mergeCrossingEdit(sides);

        expect(merge).toMatchObject({
            kind: "merged",
            text: docOf([...before, taskB("bb", true)]),
        });
        expect(merge.kind === "merged" && elementsMisplacedByMerge(merge.text, sides)).toEqual([]);
    });
});

describe("a crossing merge beside markup main read by chance", () => {
    const tasks = (first: string, last: string) => [
        `<bpmn:task id="A" name="${first}`,
        `doc a" />`,
        '<!-- <bpmn:task id="Ghost"> -->',
        '<bpmn:task id="B"',
        `    name="${last}" />`,
    ];

    it("merges two edits of tags over lines beside a comment holding a tag", () => {
        const merge = mergeCrossingEdit({
            base: docOf(tasks("a", "b")),
            theirs: docOf(tasks("a", "bb")),
            ours: docOf(tasks("aa", "b")),
        });

        expect(merge).toMatchObject({ kind: "merged", text: docOf(tasks("aa", "bb")) });
    });

    it("merges two edits after a declaration with an internal subset", () => {
        const declared = (text: string) =>
            text.replace(
                "<bpmn:definitions",
                '<!DOCTYPE d [ <!ENTITY e "x"> ]>\n<bpmn:definitions',
            );
        const task = (id: string, name: string) => `<bpmn:task id="${id}" name="${name}" />`;
        const merge = mergeCrossingEdit({
            base: declared(docOf([task("A", "a"), task("B", "b"), task("C", "c")])),
            theirs: declared(docOf([task("A", "aa"), task("B", "b"), task("C", "c")])),
            ours: declared(docOf([task("A", "a"), task("B", "b"), task("C", "cc")])),
        });

        expect(merge).toMatchObject({
            kind: "merged",
            text: declared(docOf([task("A", "aa"), task("B", "b"), task("C", "cc")])),
        });
    });
});

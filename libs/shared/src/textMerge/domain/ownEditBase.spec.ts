import { describe, expect, it } from "vitest";

import { mergeCrossingEdit } from "./crossingEdit";
import { baseUnderOwnEdits, type OwnEditSides } from "./ownEditBase";

const BASE = `<definitions id="Definitions_1">
  <process id="Process_1">
    <task id="Task_A" name="a" />
    <scriptTask id="Task_S">
      <script>x</script>
    </scriptTask>
    <scriptTask id="Task_N">
      <script>one
two</script>
    </scriptTask>
    <scriptTask id="Task_M">
      <script>first
second
third</script>
    </scriptTask>
    <conditionExpression language="groovy">x</conditionExpression>
    <task id="Task_C" />
  </process>
</definitions>
`;
const replaced = (text: string, ...pairs: [string, string][]) =>
    pairs.reduce((out, [from, to]) => out.replace(from, to), text);
const SCRIPT_X1: [string, string] = ["<script>x</script>", "<script>x1</script>"];
const SCRIPT_X12: [string, string] = ["<script>x</script>", "<script>x12</script>"];
const TASK_C: [string, string] = ['<task id="Task_C" />', '<task id="Task_C" name="ours" />'];
const TASK_A: [string, string] = ['name="a"', 'name="a1"'];
const TASK_A_TOO: [string, string] = ['name="a"', 'name="a12"'];
const TASK_S: [string, string] = ['<scriptTask id="Task_S">', '<scriptTask id="Task_S" name="s">'];
const DEFINITIONS: [string, string] = ['id="Definitions_1"', 'id="Definitions_2"'];
const SECOND: [string, string] = ["second\n", "second!\n"];
const THIRD: [string, string] = ["third<", "third!<"];
const CONDITION = 'language="groovy">x<';

describe("baseUnderOwnEdits", () => {
    const TASK_C_NAMED: [string, string] = [
        '<task id="Task_C" />',
        '<task id="Task_C" name="c" />',
    ];
    const TASK_D: [string, string] = [
        '    <task id="Task_C" />\n',
        '    <task id="Task_C" />\n    <task id="Task_D" />\n',
    ];
    const ENTER: [string, string] = ["<script>x</script>", "<script>x\n</script>"];
    const ENTER_M: [string, string] = ["second\n", "second\nmore\n"];
    const TASK_E: [string, string] = [
        '<task id="Task_C" />',
        '<task id="Task_C" /><task id="Task_E" />',
    ];

    it.each<{
        case: string;
        own: [string, string][];
        ours: [string, string][];
        under: [string, string][] | undefined;
    }>([
        {
            case: "takes the own change of a text the newer edit changed too",
            own: [SCRIPT_X1],
            ours: [SCRIPT_X12],
            under: [SCRIPT_X1],
        },
        {
            case: "leaves out an own change of a line the newer edit did not change",
            own: [SCRIPT_X1, TASK_C],
            ours: [SCRIPT_X12],
            under: [SCRIPT_X1],
        },
        {
            case: "takes the own change of an attribute the newer edit changed too",
            own: [TASK_A],
            ours: [TASK_A_TOO],
            under: [TASK_A],
        },
        {
            case: "takes the own keystroke in a line of a text over lines the newer edit typed on from",
            own: [SECOND],
            ours: [["second\n", "second!?\n"]],
            under: [SECOND],
        },
        {
            case: "takes the own change of a line the newer edit holds as written in a longer run",
            own: [SECOND],
            ours: [SECOND, THIRD],
            under: [SECOND],
        },
        {
            case: "takes an own line break in a text the newer edit changed too",
            own: [ENTER],
            ours: [["<script>x</script>", "<script>x\ny</script>"]],
            under: [ENTER],
        },
        {
            case: "takes an own line inserted into a text the newer edit typed on in",
            own: [["second\n", "second\nmore\n"]],
            ours: [["second\n", "second\nmore!\n"]],
            under: [["second\n", "second\nmore\n"]],
        },
        {
            case: "takes an own join of two lines of a text the newer edit typed on from",
            own: [["first\nsecond", "firstsecond"]],
            ours: [["first\nsecond", "firstsecond!"]],
            under: [["first\nsecond", "firstsecond"]],
        },
        {
            case: "takes an own keystroke the newer edit holds behind a change before it",
            own: [SECOND],
            ours: [["second\n", "seconD!\n"]],
            under: [SECOND],
        },
        {
            case: "takes an own keystroke repeating the character before it",
            own: [["<script>x</script>", "<script>xx</script>"]],
            ours: [["<script>x</script>", "<script>xxy</script>"]],
            under: [["<script>x</script>", "<script>xx</script>"]],
        },
        {
            case: "refuses an own deletion the newer edit typed on behind without",
            own: [["second\n", "secnd\n"]],
            ours: [["second\n", "second!\n"]],
            under: undefined,
        },
        {
            case: "refuses an own deletion the newer edit typed before without",
            own: [["second\n", "secon\n"]],
            ours: [["second\n", "Xsecond\n"]],
            under: undefined,
        },
        {
            case: "takes an own change of a line the newer edit wrote the same text on",
            own: [[CONDITION, 'language="js">y<']],
            ours: [[CONDITION, 'language="py">y<']],
            under: [[CONDITION, 'language="js">y<']],
        },
        {
            case: "refuses an own change of a text whose line the newer edit changed an attribute of",
            own: [[CONDITION, 'language="groovy">y<']],
            ours: [[CONDITION, 'language="py">x<']],
            under: undefined,
        },
        {
            case: "refuses an own character the newer edit typed another over",
            own: [["second\n", "secXnd\n"]],
            ours: [["second\n", "secYnd\n"]],
            under: undefined,
        },
        {
            case: "refuses an own repeated character where the newer edit typed another",
            own: [["<script>x</script>", "<script>xx</script>"]],
            ours: [["<script>x</script>", "<script>xy</script>"]],
            under: undefined,
        },
        {
            case: "refuses an own line inserted into a text where the newer edit inserted another",
            own: [["second\n", "second\nmore\n"]],
            ours: [["second\n", "second\nless\n"]],
            under: undefined,
        },
        {
            case: "refuses an own keystroke in a line of a text the newer edit changed elsewhere",
            own: [SECOND],
            ours: [["second\n", "Second\n"]],
            under: undefined,
        },
        {
            case: "refuses an own keystroke at the point the newer edit typed another",
            own: [SECOND],
            ours: [["second\n", "second?\n"]],
            under: undefined,
        },
        {
            case: "refuses an own line break in a line of a text the newer edit broke elsewhere",
            own: [["second\n", "sec\nond\n"]],
            ours: [["second\n", "s\necond\n"]],
            under: undefined,
        },
        {
            case: "refuses an own join of two lines of a text the newer edit kept apart",
            own: [["first\nsecond", "firstsecond"]],
            ours: [["first\nsecond", "first!\nsecond"]],
            under: undefined,
        },
        {
            case: "takes each own change the newer edit holds, each where it was made",
            own: [ENTER, SECOND],
            ours: [
                ["<script>x</script>", "<script>x\ny</script>"],
                ["second\n", "second!?\n"],
            ],
            under: [ENTER, SECOND],
        },
        {
            case: "takes own changes of two lines of a text the newer edit changed with a third",
            own: [["first\nsecond", "first!\nsecond!"]],
            ours: [["first\nsecond\nthird", "first!?\nsecond!?\nthird?"]],
            under: [["first\nsecond", "first!\nsecond!"]],
        },
        {
            case: "takes an own change of a text the newer edit broke into lines",
            own: [SCRIPT_X1],
            ours: [["<script>x</script>", "<script>x1\n2</script>"]],
            under: [SCRIPT_X1],
        },
        {
            case: "takes an own line of other tags the newer edit wrote as well",
            own: [TASK_E],
            ours: [TASK_E, SCRIPT_X12],
            under: [TASK_E],
        },
        {
            case: "takes an own element the newer edit wrote as well",
            own: [TASK_D],
            ours: [TASK_D, SCRIPT_X12],
            under: [TASK_D],
        },
        {
            case: "refuses an own change of a line the newer edit replaced with more lines",
            own: [TASK_C_NAMED],
            ours: [
                ['<task id="Task_C" />', '<task id="Task_C" name="c" />\n    <task id="Task_E" />'],
            ],
            under: undefined,
        },
        {
            case: "refuses an own line break the newer edit holds in a run over more lines",
            own: [["third<", "third\nmore<"]],
            ours: [["second\nthird<", "second?\nthird\nmore<"]],
            under: undefined,
        },
        {
            case: "refuses an own change of two attributes the newer edit changed one of",
            own: [['<task id="Task_C" />', '<task id="Task_C" name="c" async="true" />']],
            ours: [TASK_C_NAMED],
            under: undefined,
        },
        {
            case: "refuses own changes of two lines of a text the newer edit changed one of",
            own: [["first\nsecond", "first!\nsecond!"]],
            ours: [["first\n", "first!?\n"]],
            under: undefined,
        },
        {
            case: "takes an own line break the newer edit rewrote after changing another line of the text",
            own: [ENTER_M],
            ours: [["first\nsecond", "first?\nsecond\nmore!"]],
            under: [ENTER_M],
        },
        {
            case: "refuses an own change of an attribute the newer edit did not change on its line",
            own: [TASK_C_NAMED],
            ours: [['<task id="Task_C" />', '<task id="Task_C" async="true" />']],
            under: undefined,
        },
        {
            case: "refuses an own change of a line the newer edit wrote other tags on",
            own: [TASK_C_NAMED],
            ours: [['<task id="Task_C" />', '<task id="Task_C" /><task id="Task_E" />']],
            under: undefined,
        },
        {
            case: "refuses an own change of a text over lines the newer edit changed another line of",
            own: [["first\n", "first!\n"]],
            ours: [THIRD],
            under: undefined,
        },
        {
            case: "refuses an own insertion at the point the newer edit inserted another element",
            own: [TASK_D],
            ours: [[TASK_D[0], '    <task id="Task_C" />\n    <task id="Task_E" />\n']],
            under: undefined,
        },
        {
            case: "refuses an own delete of a line the newer edit changed",
            own: [['    <task id="Task_C" />\n', ""]],
            ours: [TASK_C_NAMED],
            under: undefined,
        },
        {
            case: "is the base where the newer edit changed nothing its own ones did",
            own: [TASK_C],
            ours: [SCRIPT_X12],
            under: [],
        },
        {
            case: "leaves out an own change of the line before the one the newer edit changed",
            own: [TASK_A],
            ours: [TASK_S],
            under: [],
        },
        {
            case: "leaves out an own change of the line after the one the newer edit changed",
            own: [TASK_S],
            ours: [TASK_A],
            under: [],
        },
        {
            case: "leaves out an own change of a line the newer edit inserted before",
            own: [TASK_C],
            ours: [
                ['    <task id="Task_C" />', '    <task id="Task_B" />\n    <task id="Task_C" />'],
            ],
            under: [],
        },
        {
            case: "leaves out an own insertion before the line the newer edit changed",
            own: [
                ['    <task id="Task_C" />', '    <task id="Task_B" />\n    <task id="Task_C" />'],
            ],
            ours: [TASK_C],
            under: [],
        },
        {
            case: "leaves out an own insertion at another point than the newer edit's",
            own: [
                ['    <task id="Task_C" />', '    <task id="Task_B" />\n    <task id="Task_C" />'],
            ],
            ours: [["  </process>", '    <task id="Task_Y" />\n  </process>']],
            under: [],
        },
        {
            case: "leaves out an own insertion before the first line the newer edit changed",
            own: [["<definitions", '<?xml version="1.0"?>\n<definitions']],
            ours: [DEFINITIONS],
            under: [],
        },
        {
            case: "leaves out an own insertion before a text over lines the newer edit changed",
            own: [
                [
                    "      <script>first",
                    "      <documentation>d</documentation>\n      <script>first",
                ],
            ],
            ours: [THIRD],
            under: [],
        },
        {
            case: "leaves out an own change after a text over lines the newer edit changed",
            own: [TASK_C],
            ours: [THIRD],
            under: [],
        },
        {
            case: "leaves out an own change of another text over lines than the newer edit's",
            own: [["two<", "two!<"]],
            ours: [THIRD],
            under: [],
        },
    ])("$case", ({ own, ours, under }) => {
        const sides: OwnEditSides = {
            base: BASE,
            ours: replaced(BASE, ...ours),
            own: replaced(BASE, ...own),
        };

        expect(baseUnderOwnEdits(sides)).toBe(under && replaced(BASE, ...under));
    });

    it("lets the newer edit win where it changed what the own ones did and keeps the rest of them", () => {
        const own = replaced(BASE, SCRIPT_X1, TASK_C);
        const ours = replaced(BASE, SCRIPT_X12);
        const base = baseUnderOwnEdits({ base: BASE, ours, own });

        expect(mergeCrossingEdit({ base: BASE, ours, theirs: own })).toEqual({ kind: "sameLines" });
        expect(mergeCrossingEdit({ base: base!, ours, theirs: own })).toMatchObject({
            kind: "merged",
            text: replaced(BASE, SCRIPT_X12, TASK_C),
        });
    });

    it("reads every side with LF line endings", () => {
        const crlf = (text: string) => text.replaceAll("\n", "\r\n");

        expect(
            baseUnderOwnEdits({
                base: crlf(BASE),
                ours: replaced(BASE, SCRIPT_X12),
                own: crlf(replaced(BASE, SCRIPT_X1)),
            }),
        ).toBe(replaced(BASE, SCRIPT_X1));
    });

    it("is not known past the diff's bound", () => {
        const long = Array.from({ length: 1200 }, (_, index) => `<l${index}/>`).join("\n");

        expect(
            baseUnderOwnEdits({
                base: long,
                ours: long.replace(/<l(\d+)\/>/g, "<m$1/>"),
                own: long.replace("<l0/>", "<l0 own/>"),
            }),
        ).toBeUndefined();
    });
});

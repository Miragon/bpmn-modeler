import { describe, expect, it } from "vitest";

import { mergeCrossingEdit } from "./crossingEdit";
import { baseUnderOwnEdits, type OwnEditSides } from "./ownEditBase";

const BASE = `<definitions id="Definitions_1">
  <process id="Process_1">
    <task id="Task_A" name="a" />
    <scriptTask id="Task_S">
      <script>x</script>
    </scriptTask>
    <scriptTask id="Task_M">
      <script>first
second
third</script>
    </scriptTask>
    <task id="Task_C" />
  </process>
</definitions>
`;
const replaced = (text: string, ...pairs: [string, string][]) =>
    pairs.reduce((out, [from, to]) => out.replace(from, to), text);
const SCRIPT_X1: [string, string] = ["<script>x</script>", "<script>x1</script>"];
const SCRIPT_X12: [string, string] = ["<script>x</script>", "<script>x12</script>"];
const TASK_C: [string, string] = ['<task id="Task_C" />', '<task id="Task_C" name="ours" />'];

describe("baseUnderOwnEdits", () => {
    it.each<{
        case: string;
        own: [string, string][];
        ours: [string, string][];
        under: [string, string][];
    }>([
        {
            case: "takes the own change of the line the newer edit changed too",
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
            case: "takes the own change of a text over lines the newer edit changed on another line",
            own: [["first\n", "first!\n"]],
            ours: [["third<", "third!<"]],
            under: [["first\n", "first!\n"]],
        },
        {
            case: "takes the own insertion at the point the newer edit inserted at",
            own: [
                [
                    '    <task id="Task_C" />\n',
                    '    <task id="Task_C" />\n    <task id="Task_D" />\n',
                ],
            ],
            ours: [
                [
                    '    <task id="Task_C" />\n',
                    '    <task id="Task_C" />\n    <task id="Task_E" />\n',
                ],
            ],
            under: [
                [
                    '    <task id="Task_C" />\n',
                    '    <task id="Task_C" />\n    <task id="Task_D" />\n',
                ],
            ],
        },
        {
            case: "is the base where the newer edit changed nothing its own ones did",
            own: [TASK_C],
            ours: [SCRIPT_X12],
            under: [],
        },
    ])("$case", ({ own, ours, under }) => {
        const sides: OwnEditSides = {
            base: BASE,
            ours: replaced(BASE, ...ours),
            own: replaced(BASE, ...own),
        };

        expect(baseUnderOwnEdits(sides)).toBe(replaced(BASE, ...under));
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

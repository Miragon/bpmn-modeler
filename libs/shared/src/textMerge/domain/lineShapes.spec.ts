import { describe, expect, it } from "vitest";

import { LINEAR_TIME_TIMEOUT } from "../../testing/linearTime";
import { textReading } from "./textReading";

const shapes = (text: string) => {
    const reading = textReading(text);
    return reading.lines.map((_line, at) => reading.shapeOn(at));
};

const brief = (text: string) =>
    shapes(text).map(({ depth, opening, inTag, tagRunsOn }) => ({
        depth,
        opening:
            opening && `${opening.localName}${opening.attributes}${opening.selfClosing ? "/" : ""}`,
        ...(inTag ? { inTag } : {}),
        ...(tagRunsOn ? { tagRunsOn } : {}),
    }));

describe("lineShapes", () => {
    it.each<[string, string, ReturnType<typeof brief>]>([
        [
            "opens with the start tag at the line's first column and counts each tag",
            '  <bpmn:task id="A">\n    <x/><y>text</y>\n  </bpmn:task>',
            [
                { depth: 1, opening: 'task id="A"' },
                { depth: 0, opening: "x/" },
                { depth: -1, opening: undefined },
            ],
        ],
        [
            "opens with no tag after a close or text at the line's start",
            '<r></a><b id="B">\ntext <c id="C"/></r>',
            [
                { depth: 1, opening: "r" },
                { depth: -1, opening: undefined },
            ],
        ],
        [
            "reads a `>` inside a quoted value as text",
            '<a name="x > y" id="A">',
            [{ depth: 1, opening: 'a name="x > y" id="A"' }],
        ],
        [
            "counts a tag over lines on the line it starts on, and opens with it there",
            '<p>\n  <a id="A"\n     name="x">\n  </a>\n</p>',
            [
                { depth: 1, opening: "p" },
                { depth: 1, opening: 'a id="A"\n     name="x"', tagRunsOn: true },
                { depth: 0, opening: undefined, inTag: true },
                { depth: -1, opening: undefined },
                { depth: -1, opening: undefined },
            ],
        ],
        [
            "reads the tags after a tag that ends on a later line on that line",
            '<p><a id="A"\n  /><b/></p>',
            [
                { depth: 1, opening: "p", tagRunsOn: true },
                { depth: -1, opening: undefined, inTag: true },
            ],
        ],
        [
            "counts a tag over three lines once, with a quoted value past its line",
            '<a id="A"\n  name="x\n  y">\n</a>',
            [
                { depth: 1, opening: 'a id="A"\n  name="x\n  y"', tagRunsOn: true },
                { depth: 0, opening: undefined, inTag: true },
                { depth: 0, opening: undefined, inTag: true },
                { depth: -1, opening: undefined },
            ],
        ],
        [
            "reads markup in a section as text, and an opener in a quoted value as text",
            '<!-- <a id="A">\n</b> -->\n<c n="<!--"><![CDATA[</c>]]></c>',
            [
                { depth: 0, opening: undefined },
                { depth: 0, opening: undefined },
                { depth: 0, opening: 'c n="<!--"' },
            ],
        ],
    ])("%s", (_rule, text, expected) => {
        expect(brief(text)).toEqual(expected);
    });

    it("reads a tag that never ends as no tag", () => {
        expect(brief('<a id="A"\n  b="1"')).toEqual([
            { depth: 0, opening: undefined },
            { depth: 0, opening: undefined },
        ]);
    });

    it(
        "reads a tag that never ends before many lines in time linear in the lines",
        LINEAR_TIME_TIMEOUT,
        () => {
            const lines = (count: number) =>
                [
                    '<a id="A" name="open',
                    ...Array.from({ length: count }, (_, at) => `line ${at}`),
                ].join("\n");
            const time = (count: number) => {
                const runs = [0, 1, 2].map(() => {
                    const text = lines(count);
                    const start = performance.now();
                    textReading(text).shapeOn(0);
                    return performance.now() - start;
                });
                return runs.sort((a, b) => a - b)[1];
            };
            time(16_000);
            // Four times the lines: linear is about four times the time, quadratic sixteen.
            expect(time(64_000)).toBeLessThan(10 * time(16_000) + 20);
        },
    );
});

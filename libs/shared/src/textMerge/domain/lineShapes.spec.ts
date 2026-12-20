import { describe, expect, it } from "vitest";

import { lineShapes } from "./lineShapes";
import { textReading } from "./textReading";

const shapes = (text: string) =>
    lineShapes(textReading(text).read).map(({ depth, opening, inTag, tagRunsOn }) => ({
        depth,
        opening:
            opening && `${opening.localName}${opening.attributes}${opening.selfClosing ? "/" : ""}`,
        ...(inTag ? { inTag } : {}),
        ...(tagRunsOn ? { tagRunsOn } : {}),
    }));

describe("lineShapes", () => {
    it.each<[string, string, ReturnType<typeof shapes>]>([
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
            '</a><b id="B">\ntext <c id="C"/>',
            [
                { depth: 0, opening: undefined },
                { depth: 0, opening: undefined },
            ],
        ],
        [
            "reads a `>` inside a quoted value as text",
            '<a name="x > y" id="A">',
            [{ depth: 1, opening: 'a name="x > y" id="A"' }],
        ],
        [
            "takes a `<` before the tag's end for text, as XML allows none in a tag",
            '<a b="<c>">\n<d x="1" <e/>',
            [
                { depth: 1, opening: undefined },
                { depth: 0, opening: undefined },
            ],
        ],
        [
            "counts a tag that runs over lines on the line it starts on",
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
            '<a id="A"\n  /><b/></p>',
            [
                { depth: 0, opening: 'a id="A"\n  /', tagRunsOn: true },
                { depth: -1, opening: undefined, inTag: true },
            ],
        ],
        [
            "reads markup in a section as text",
            '<!-- <a id="A">\n</b> -->\n<c><![CDATA[</c>]]></c>',
            [
                { depth: 0, opening: undefined },
                { depth: 0, opening: undefined },
                { depth: 0, opening: "c" },
            ],
        ],
    ])("%s", (_rule, text, expected) => {
        expect(shapes(text)).toEqual(expected);
    });

    it("counts a tag over three lines once, with a quoted value past its line", () => {
        expect(shapes('<a id="A"\n  name="x\n  y">\n</a>')).toEqual([
            { depth: 1, opening: 'a id="A"\n  name="x\n  y"', tagRunsOn: true },
            { depth: 0, opening: undefined, inTag: true },
            { depth: 0, opening: undefined, inTag: true },
            { depth: -1, opening: undefined },
        ]);
    });

    it("takes a `<` in a quoted value that never closes for text", () => {
        expect(shapes('<a b="x <c/>')).toEqual([{ depth: 0, opening: undefined }]);
    });

    it("marks a tag that never ends as running on", () => {
        expect(shapes('<a id="A"\n  b="1"')).toEqual([
            { depth: 0, opening: undefined, tagRunsOn: true },
            { depth: 0, opening: undefined, inTag: true },
        ]);
    });
});

import { describe, expect, it } from "vitest";

import { MASKED, sectionTextOn, textReading } from "./textReading";
import { markupSections, xmlTags } from "./xmlTags";

const sectionTexts = (text: string) =>
    markupSections(text).map(([start, end]) => text.slice(start, end));

describe("markupSections", () => {
    it.each<[string, string, string[]]>([
        [
            "finds comments, CDATA sections and processing instructions in order",
            '<?xml version="1.0"?><a><!-- x --><b><![CDATA[<c>]]></b><?p <d> ?></a>',
            ['<?xml version="1.0"?>', "<!-- x -->", "<![CDATA[<c>]]>", "<?p <d> ?>"],
        ],
        [
            "opens nothing with an opener inside another section",
            "<?p <!-- ?><a/> --><!-- <![CDATA[ --><b/>]]>",
            ["<?p <!-- ?>", "<!-- <![CDATA[ -->"],
        ],
        [
            "runs a section that is never closed to the text's end",
            "<a><!-- <b/>\n</a>",
            ["<!-- <b/>\n</a>"],
        ],
        [
            "takes a declaration for no section and reads on after it",
            "<!-- a --><!DOCTYPE d><?p?><a><!-- b --></a>",
            ["<!-- a -->", "<?p?>", "<!-- b -->"],
        ],
        ["finds none in a text without one", "<a><b/></a>", []],
    ])("%s", (_rule, text, sections) => {
        expect(sectionTexts(text)).toEqual(sections);
    });
});

describe("xmlTags", () => {
    it("reads no tag inside a processing instruction", () => {
        const names = [...xmlTags('<a><?p <b id="X"> ?><c/></a>')].map((tag) => tag.localName);

        expect(names).toEqual(["a", "c", "a"]);
    });
});

describe("textReading", () => {
    const masked = (text: string) => text.replace(/[^\n]/g, MASKED);

    it("reads each line with every character of a section masked, a blank line in one too", () => {
        const text = '<a> <!-- <b id="X">\n\n  </b> --> <c/>\n<?p <d> ?>\n<e/>';

        expect(textReading(text).read).toEqual([
            `<a> ${masked('<!-- <b id="X">')}`,
            MASKED,
            `${masked("  </b> -->")} <c/>`,
            masked("<?p <d> ?>"),
            "<e/>",
        ]);
        expect(textReading(text).sectionsOn).toEqual([[0], [0], [0], [1], []]);
    });

    it("reads a text without a section as written", () => {
        const { lines, read } = textReading("<a>\n<b/>\n</a>");

        expect(read).toBe(lines);
    });

    it.each<[string, string, string[][]]>([
        [
            "reads each id attribute of a line, in either quotes",
            `<a id="A"><b id='B' /></a>`,
            [["A", "B"]],
        ],
        [
            "reads no attribute that only ends in id",
            '<s bpmnElement="A" data-id="B" camunda:id="C"/>',
            [[]],
        ],
        [
            "reads no id inside a section",
            '<a id="A"> <!-- <b id="B">\n<c id="C"> -->\n<![CDATA[\n<d id="D">]]></a>',
            [["A"], [], [], []],
        ],
        [
            "reads an id on the line its attribute stands on",
            '<a name="x"\n   id="A">\n</a>',
            [[], ["A"], []],
        ],
    ])("%s", (_rule, text, ids) => {
        const reading = textReading(text);

        expect(reading.lines.map((_line, at) => reading.idsOn(at))).toEqual(ids);
        expect(reading.lines.map((_line, at) => reading.carriesId(at))).toEqual(
            ids.map((onLine) => onLine.length > 0),
        );
    });

    it("gives the text of the sections on a line, trimmed, and none for a line without one", () => {
        const reading = textReading("<a> <!-- x\n  y --> <b/>\n<c/>");

        expect([0, 1, 2].map((line) => sectionTextOn(reading, line))).toEqual([
            "<!-- x",
            "y -->",
            "",
        ]);
    });

    it("reads a text once for the readers that ask for it in turn", () => {
        const text = "<a><b/></a>";

        expect(textReading(text)).toBe(textReading(`${text}`));
    });

    it("keeps the eight texts read last, a text read again as the latest", () => {
        const first = textReading("<first/>");
        for (let text = 0; text < 6; text++) textReading(`<t${text}/>`);
        expect(textReading("<first/>")).toBe(first);
        for (let text = 0; text < 7; text++) textReading(`<u${text}/>`);
        expect(textReading("<first/>")).toBe(first);
        for (let text = 0; text < 8; text++) textReading(`<v${text}/>`);
        expect(textReading("<first/>")).not.toBe(first);
    });
});

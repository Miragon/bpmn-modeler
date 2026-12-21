import { describe, expect, it } from "vitest";

import { MASKED, sectionTextOn, textReading, withTextReadings } from "./textReading";
import { markupScan, markupSections, xmlTags } from "./xmlTags";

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
            "takes a declaration for a section and reads on after it",
            "<!-- a --><!DOCTYPE d><?p?><a><!-- b --></a>",
            ["<!-- a -->", "<!DOCTYPE d>", "<?p?>", "<!-- b -->"],
        ],
        [
            "closes a section at the first closer from its `<`, as the parser does",
            "<a><!--><b/><!---><c/><?><d/></a>",
            ["<!-->", "<!--->", "<?>"],
        ],
        [
            "closes a processing instruction at `?>` whatever it starts with",
            "<a><?[CDATA[?><b/>]]><?--?><c/>--></a>",
            ["<?[CDATA[?>", "<?--?>"],
        ],
        [
            "opens nothing at an opener inside a quoted value of a tag",
            `<a name="x <!-- y" b='<?z' c="<![CDATA[w"><!-- c --></a>`,
            ["<!-- c -->"],
        ],
        ["finds none in a text without one", "<a><b/></a>", []],
    ])("%s", (_rule, text, sections) => {
        expect(sectionTexts(text)).toEqual(sections);
    });
});

describe("markupScan", () => {
    it.each([
        ["a comment never closed", "<a><!-- b</a>"],
        ["a CDATA section never closed", "<a><![CDATA[ b</a>"],
        ["a processing instruction never closed", "<a><? b</a>"],
        ["a tag never closed", '<a><b id="B"</a>'],
        ["a `<` inside a quoted value", '<a name="x <!-- y"/>'],
        ["a `<` inside a tag", "<a <b/>"],
        ["a quote that never closes in a tag", '<a name="x/>'],
        ["a name the parser does not take", "<a>1 < 2</a>"],
        ["a tag the tag pattern cannot read", "<a/b><c/>"],
    ])("reads a text with %s as unreadable", (_rule, text) => {
        expect(markupScan(text).unreadable).toBe(true);
    });

    it("reads a text whose markup the parser reads alike as readable", () => {
        const text = `<?xml version="1.0"?>\n<a x='1' y="2>3">\n<!-- <b> --><![CDATA[<c>]]><d\n  e="f"/></a>`;

        expect(markupScan(text).unreadable).toBe(false);
    });

    it.each([
        [
            "an internal subset",
            '<!DOCTYPE d [ <!ENTITY e "x"> ]>\n<a/>',
            '<!DOCTYPE d [ <!ENTITY e "x">',
        ],
        ["a quote that never closes", '<!DOCTYPE d "x>\n<a/>', '<!DOCTYPE d "x>'],
    ])(
        "reads a declaration with %s up to its first `>` outside quotes, as the parser does",
        (_rule, text, section) => {
            const { sections, unreadable } = markupScan(text);

            expect(sections.map(([from, to]) => text.slice(from, to))).toEqual([section]);
            expect(unreadable).toBe(false);
        },
    );

    it("reads a text holding the mask character as unreadable", () => {
        expect(textReading("<a>\u0001</a>").unreadable).toBe(true);
    });

    it("reads a declaration as a section of a readable text", () => {
        expect(markupScan("<!DOCTYPE d>\n<a/>")).toEqual({
            sections: [[0, 12]],
            tags: [13, 17],
            unreadable: false,
        });
    });

    it("reads on past a tag it cannot read, at the next `<`", () => {
        expect(markupScan("<a/b> x <!-- y -->").sections).toEqual([[8, 18]]);
    });
});

describe("xmlTags", () => {
    it("reads no tag inside a processing instruction", () => {
        const names = [...xmlTags('<a><?p <b id="X"> ?><c/></a>')].map((tag) => tag.localName);

        expect(names).toEqual(["a", "c", "a"]);
    });

    it("reads a tag's attributes without its closing `/>` or `>`", () => {
        const attributes = [...xmlTags('<a id="A"><b x="1"/></a>')].map((tag) => tag.attributes);

        expect(attributes).toEqual([' id="A"', ' x="1"', ""]);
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

    it("keeps the eight texts read last in a scope, a text read again as the latest", () => {
        withTextReadings(() => {
            const first = textReading("<first/>");
            for (let text = 0; text < 6; text++) textReading(`<t${text}/>`);
            expect(textReading("<first/>")).toBe(first);
            for (let text = 0; text < 7; text++) textReading(`<u${text}/>`);
            expect(textReading("<first/>")).toBe(first);
            for (let text = 0; text < 8; text++) textReading(`<v${text}/>`);
            expect(textReading("<first/>")).not.toBe(first);
        });
    });

    it("keeps the readings of an outer scope where an inner one ends", () => {
        withTextReadings(() => {
            const outer = textReading("<outer/>");
            withTextReadings(() => textReading("<inner/>"));

            expect(textReading("<outer/>")).toBe(outer);
        });
    });

    it("keeps one reading outside a scope", () => {
        const first = textReading("<alone/>");
        textReading("<other/>");

        expect(textReading("<alone/>")).not.toBe(first);
    });

    it("keeps only the last text read once its outermost scope ends", () => {
        const [first, last] = withTextReadings(() =>
            withTextReadings(() => [textReading("<first/>"), textReading("<last/>")]),
        );

        expect(textReading("<last/>")).toBe(last);
        expect(textReading("<first/>")).not.toBe(first);
        expect(textReading("<first/>")).toBe(textReading("<first/>"));
    });
});

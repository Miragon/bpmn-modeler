import { describe, expect, it } from "vitest";

import { documentReplacement, minimalReplacement } from "./textReplacement";

describe("minimalReplacement", () => {
    it("finds nothing to replace in identical texts", () => {
        expect(minimalReplacement('{"a":1}', '{"a":1}')).toBeUndefined();
    });

    it.each([
        ["a changed value", '{"name":"Old"}', '{"name":"New"}', { start: 9, end: 12, text: "New" }],
        ["an insertion", "abc", "abXc", { start: 2, end: 2, text: "X" }],
        ["a deletion", "abXc", "abc", { start: 2, end: 3, text: "" }],
        ["an append", "abc", "abcd", { start: 3, end: 3, text: "d" }],
        ["a whole new text", "abc", "xyz", { start: 0, end: 3, text: "xyz" }],
        ["an emptied text", "abc", "", { start: 0, end: 3, text: "" }],
        ["a repeated character", "aaa", "aaaa", { start: 3, end: 3, text: "a" }],
    ])("replaces only %s", (_, oldText, newText, replacement) => {
        expect(minimalReplacement(oldText, newText)).toEqual(replacement);
    });

    it.each([
        ["an inserted carriage return", "a\r\nb", "a\r\r\nb", { start: 1, end: 1, text: "\r" }],
        ["a changed line break", "a\r\nb", "a\nb", { start: 1, end: 3, text: "\n" }],
        ["a changed emoji", "a😀b", "a😁b", { start: 1, end: 3, text: "😁" }],
        ["an emoji after the same high surrogate", "😀", "😀😁", { start: 2, end: 2, text: "😁" }],
    ])("keeps %s whole", (_, oldText, newText, replacement) => {
        const result = minimalReplacement(oldText, newText);

        expect(result).toEqual(replacement);
        expect(oldText.slice(0, result!.start) + result!.text + oldText.slice(result!.end)).toBe(
            newText,
        );
    });

    it("never splits a line break or surrogate pair at either end", () => {
        const texts = ["\r\n", "a\r\nb", "😀", "x😀y", "\r\n😀\r\n", "ab", ""];
        for (const oldText of texts) {
            for (const newText of texts) {
                const result = minimalReplacement(oldText, newText);
                if (!result) {
                    expect(oldText).toBe(newText);
                    continue;
                }
                const { start, end, text } = result;
                expect(oldText.slice(0, start) + text + oldText.slice(end)).toBe(newText);
                for (const boundary of [start, end]) {
                    expect(splitsPair(oldText, boundary)).toBe(false);
                }
            }
        }
    });
});

function splitsPair(text: string, index: number): boolean {
    const before = text.charCodeAt(index - 1);
    const after = text.charCodeAt(index);
    const crlf = text[index - 1] === "\r" && text[index] === "\n";
    const surrogate = before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff;
    return crlf || surrogate;
}

describe("documentReplacement", () => {
    const crlf = '<definitions>\r\n  <process id="a"/>\r\n</definitions>\r\n';

    it.each([
        {
            write: "an edit of a CRLF document with LF line endings",
            documentText: crlf,
            written: '<definitions>\n  <process id="abc"/>\n</definitions>\n',
            lineEnding: "\r\n",
            replacement: { start: 31, end: 31, text: "bc" },
        },
        {
            write: "an added line of a CRLF document",
            documentText: "a\r\nc\r\n",
            written: "a\nb\nc\n",
            lineEnding: "\r\n",
            replacement: { start: 3, end: 3, text: "b\r\n" },
        },
        {
            write: "an added line with a lone CR",
            documentText: "a\nc\n",
            written: "a\rb\rc\r",
            lineEnding: "\n",
            replacement: { start: 2, end: 2, text: "b\n" },
        },
    ] as const)(
        "replaces only what changed in $write, in the document's line ending",
        ({ documentText, written, lineEnding, replacement }) => {
            expect(documentReplacement(documentText, written, lineEnding)).toEqual(replacement);
        },
    );

    it.each([
        {
            document: "CRLF",
            documentText: crlf,
            written: crlf.replace(/\r\n/g, "\n"),
            lineEnding: "\r\n",
        },
        {
            document: "LF",
            documentText: crlf.replace(/\r\n/g, "\n"),
            written: crlf,
            lineEnding: "\n",
        },
    ] as const)(
        "finds nothing to replace in a $document document written with other line endings",
        ({ documentText, written, lineEnding }) => {
            expect(documentReplacement(documentText, written, lineEnding)).toBeUndefined();
        },
    );
});

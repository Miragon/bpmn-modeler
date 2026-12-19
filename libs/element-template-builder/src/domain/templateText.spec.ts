import { describe, expect, it } from "vitest";

import { textFormatOf } from "./templateText";

describe("textFormatOf", () => {
    it.each([
        ["two spaces", '{\n  "a": 1\n}', { insertSpaces: true, tabSize: 2, eol: "\n" }],
        [
            "four spaces",
            '{\n    "a": {\n        "b": 1\n    }\n}',
            { insertSpaces: true, tabSize: 4, eol: "\n" },
        ],
        ["tabs", '{\n\t"a": 1\n}', { insertSpaces: false, tabSize: 1, eol: "\n" }],
        ["CRLF", '{\r\n  "a": 1\r\n}', { insertSpaces: true, tabSize: 2, eol: "\r\n" }],
        ["a single line", '{"a":1}', { insertSpaces: true, tabSize: 2, eol: "\n" }],
    ])("reads %s", (_, text, format) => {
        expect(textFormatOf(text)).toEqual(format);
    });
});

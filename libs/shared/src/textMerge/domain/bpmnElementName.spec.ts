import { describe, expect, it } from "vitest";

import { bpmnElementName } from "./bpmnElementName";

describe("bpmnElementName", () => {
    it.each<[string, string, string | undefined]>([
        [
            "reads the name on the line that carries the id",
            '<a>\n  <t id="A" name="Ship" />\n</a>',
            "Ship",
        ],
        ["reads a name in single quotes", "<t id='A' name='Ship' />", "Ship"],
        [
            "skips a comment that holds a line like it",
            '<!-- <t id="A" name="Old"> -->\n<t id="A" name="New" />',
            "New",
        ],
        [
            "skips a line that carries the id without a name",
            '<t id="A">\n<n id="A" name="Later" />',
            "Later",
        ],
        ["reads no name of another element", '<t id="AB" name="Other" />', undefined],
        [
            "reads no name of a DI node that draws it",
            '<s id="A_di" bpmnElement="A" name="DI" />',
            undefined,
        ],
    ])("%s", (_rule, text, name) => {
        expect(bpmnElementName(text, "A")).toBe(name);
    });
});

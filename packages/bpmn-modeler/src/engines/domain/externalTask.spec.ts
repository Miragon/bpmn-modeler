import { describe, expect, it } from "vitest";

import { losesErrorDefinitions } from "./externalTask";

describe("losesErrorDefinitions", () => {
    it.each([
        { before: "external", after: undefined, loses: true },
        { before: "external", after: "connector", loses: true },
        { before: "external", after: "external", loses: false },
        { before: undefined, after: "external", loses: false },
        { before: undefined, after: undefined, loses: false },
        { before: "connector", after: undefined, loses: false },
    ])("is $loses for an edit from $before to $after", ({ before, after, loses }) => {
        expect(losesErrorDefinitions(before, after)).toBe(loses);
    });
});

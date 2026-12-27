import { describe, expect, it } from "vitest";

import { isSubProcessPlane } from "./planeRoot";

const root = (...types: string[]) => ({
    businessObject: { $instanceOf: (type: string) => types.includes(type) },
});

describe("isSubProcessPlane", () => {
    it.each([
        { name: "a sub-process", plane: root("bpmn:SubProcess"), expected: true },
        {
            name: "a transaction",
            plane: root("bpmn:Transaction", "bpmn:SubProcess"),
            expected: true,
        },
        { name: "a process", plane: root("bpmn:Process"), expected: false },
        { name: "the root an empty canvas makes up", plane: {}, expected: false },
        { name: "an object of no BPMN type", plane: { businessObject: {} }, expected: false },
    ])("for the plane of $name: $expected", ({ plane, expected }) => {
        expect(isSubProcessPlane(plane)).toBe(expected);
    });
});

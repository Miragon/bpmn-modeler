import { describe, expect, it } from "vitest";

import {
    generateLargeC7Model,
    largeModelPresets,
} from "../../../../../scripts/perf/largeBpmnModel.mjs";
import { nameIn } from "./bpmnTextFacts";
import { changedMiddle, firstNamedIdIn, spanningAsciiChange } from "./largeMiddleChange";

const TEXT = generateLargeC7Model(largeModelPresets[500]).xml;

describe("spanningAsciiChange", () => {
    it("renames the first named element in ASCII, to another length each try", () => {
        const first = spanningAsciiChange(TEXT, 0);
        const second = spanningAsciiChange(first.text, 1);
        expect(first.elementId).toBe("start_0");
        expect(nameIn(second.text, "start_0")).toBe(second.name);
        expect(/^[\x20-\x7e]*$/.test(first.name + second.name)).toBe(true);
        expect(second.text.length).not.toBe(first.text.length);
    });

    it("changes a middle that spans nearly the whole text, so designIQ replaces it in one edit", () => {
        const { text } = spanningAsciiChange(TEXT, 0);
        const { start, endPrev } = changedMiddle(TEXT, text);
        expect(start).toBeLessThan(2_048);
        expect(TEXT.length - endPrev).toBeLessThan(5 * 1_024);
    });

    it("moves the last waypoint by one and back, so the model's shape stays", () => {
        const once = spanningAsciiChange(TEXT, 0).text;
        const twice = spanningAsciiChange(once, 1).text;
        const lastWaypointY = (text: string) =>
            [...text.matchAll(/<di:waypoint [^>]*y="(\d+)"/g)].at(-1)?.[1];
        expect(Number(lastWaypointY(once)) - Number(lastWaypointY(TEXT))).toBe(1);
        expect(lastWaypointY(twice)).toBe(lastWaypointY(TEXT));
    });
});

describe("firstNamedIdIn", () => {
    it("finds the first element with a name", () => {
        expect(firstNamedIdIn('<bpmn:process id="P"><bpmn:task id="A" name="a" />')).toBe("A");
    });
});

describe("changedMiddle", () => {
    it.each([
        ["abcXdef", "abcYYdef", { start: 3, endPrev: 4, endNext: 5 }],
        ["same", "same", { start: 4, endPrev: 4, endNext: 4 }],
        ["aaa", "aaaa", { start: 3, endPrev: 3, endNext: 4 }],
    ])("of %j and %j", (prev, next, expected) => {
        expect(changedMiddle(prev, next)).toEqual(expected);
    });
});

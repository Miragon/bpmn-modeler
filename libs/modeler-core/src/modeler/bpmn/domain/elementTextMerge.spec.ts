import { describe, expect, it } from "vitest";

import { BODY_PROPERTY, mergeElementTexts } from "./elementTextMerge";

const NS = 'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"';

describe("mergeElementTexts", () => {
    it.each([
        {
            name: "an attribute each side changed",
            base: `<bpmn:task ${NS} id="A" name="Check" />`,
            current: `<bpmn:task ${NS} id="A" name="Verify" />`,
            incoming: `<bpmn:task ${NS} id="A" name="Check" camunda:jobPriority="5" />`,
            text: `<bpmn:task ${NS} id="A" name="Verify" camunda:jobPriority="5" />`,
            peerWon: [],
        },
        {
            name: "an attribute the page removed",
            base: `<bpmn:task ${NS} id="A" name="Check" camunda:jobPriority="5" />`,
            current: `<bpmn:task ${NS} id="A" name="Verify" camunda:jobPriority="5" />`,
            incoming: `<bpmn:task ${NS} id="A" name="Check" />`,
            text: `<bpmn:task ${NS} id="A" name="Verify" />`,
            peerWon: [],
        },
        {
            name: "the peer's value where both changed one attribute",
            base: `<bpmn:task ${NS} id="A" name="Check" />`,
            current: `<bpmn:task ${NS} id="A" name="Verify" />`,
            incoming: `<bpmn:task ${NS} id="A" name="Inspect" />`,
            text: `<bpmn:task ${NS} id="A" name="Verify" />`,
            peerWon: ["name"],
        },
        {
            name: "a body the page added to a renamed element",
            base: `<bpmn:task ${NS} id="A" name="Check" />`,
            current: `<bpmn:task ${NS} id="A" name="Verify" />`,
            incoming: `<bpmn:task ${NS} id="A" name="Check">\n  <bpmn:documentation>x</bpmn:documentation>\n</bpmn:task>`,
            text: `<bpmn:task ${NS} id="A" name="Verify">\n  <bpmn:documentation>x</bpmn:documentation>\n</bpmn:task>`,
            peerWon: [],
        },
        {
            name: "the peer's body where both changed one body line",
            base: `<bpmn:task ${NS} id="A">\n  <bpmn:documentation>x</bpmn:documentation>\n</bpmn:task>`,
            current: `<bpmn:task ${NS} id="A">\n  <bpmn:documentation>y</bpmn:documentation>\n</bpmn:task>`,
            incoming: `<bpmn:task ${NS} id="A" name="N">\n  <bpmn:documentation>z</bpmn:documentation>\n</bpmn:task>`,
            text: `<bpmn:task ${NS} id="A" name="N">\n  <bpmn:documentation>y</bpmn:documentation>\n</bpmn:task>`,
            peerWon: [BODY_PROPERTY],
        },
    ])("keeps $name", ({ base, current, incoming, text, peerWon }) => {
        expect(mergeElementTexts({ base, current, incoming })).toEqual({ text, peerWon });
    });

    it("answers nothing for texts of different tags", () => {
        expect(
            mergeElementTexts({
                base: `<bpmn:task ${NS} id="A" />`,
                current: `<bpmn:userTask ${NS} id="A" />`,
                incoming: `<bpmn:task ${NS} id="A" name="N" />`,
            }),
        ).toBeUndefined();
    });

    it("reads a start tag whose attribute value holds a closing bracket", () => {
        const merged = mergeElementTexts({
            base: `<bpmn:task ${NS} id="A" name="a &gt; b" />`,
            current: `<bpmn:task ${NS} id="A" name="a > c" />`,
            incoming: `<bpmn:task ${NS} id="A" name="a &gt; b" camunda:jobPriority="1" />`,
        });
        expect(merged?.text).toBe(
            `<bpmn:task ${NS} id="A" name="a > c" camunda:jobPriority="1" />`,
        );
    });
});

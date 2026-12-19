import { describe, expect, it } from "vitest";

import type { ElementTemplateView } from "@miragon/bpmn-modeler-types/domain";

import { offersTypePick } from "./templateTypePick";

const template = {
    id: "t1",
    name: "Multi",
    appliesTo: ["bpmn:ServiceTask", "bpmn:SendTask"],
    properties: [],
} as unknown as ElementTemplateView;

describe("offersTypePick", () => {
    it("offers a pick for a template applying to several types", () => {
        expect(offersTypePick(template)).toBe(true);
    });

    it.each([
        ["no template", undefined],
        ["a single-type template", { ...template, appliesTo: ["bpmn:ServiceTask"] }],
        [
            "a template fixing its element type",
            {
                ...template,
                appliesTo: ["bpmn:IntermediateCatchEvent", "bpmn:IntermediateThrowEvent"],
                elementType: {
                    value: "bpmn:IntermediateCatchEvent",
                    eventDefinition: "bpmn:MessageEventDefinition",
                },
            },
        ],
    ])("offers no pick for %s", (_case, candidate) => {
        expect(offersTypePick(candidate)).toBe(false);
    });
});

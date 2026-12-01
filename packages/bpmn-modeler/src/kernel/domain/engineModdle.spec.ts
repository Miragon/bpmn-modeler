import { describe, expect, it } from "vitest";

import { missingEngineModdle, missingEngineModdleWarning } from "./engineModdle";

const tagged = (platform: string, version: string) =>
    `<?xml version="1.0"?><bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:modeler="http://camunda.org/schema/modeler/1.0" modeler:executionPlatform="${platform}" modeler:executionPlatformVersion="${version}"></bpmn:definitions>`;
const C7 = tagged("Camunda Platform", "7.24.0");
const C8 = tagged("Camunda Cloud", "8.8.0");
const UNTAGGED = `<?xml version="1.0"?><bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"></bpmn:definitions>`;
const CAMUNDA_URI = "http://camunda.org/schema/1.0/bpmn";
const ZEEBE_URI = "http://camunda.org/schema/zeebe/1.0";

describe("missingEngineModdle", () => {
    it.each([
        { name: "a C7 model without the camunda package", xml: C7, uris: [], missing: "c7" },
        {
            name: "a C8 model without the zeebe package",
            xml: C8,
            uris: [CAMUNDA_URI],
            missing: "c8",
        },
        {
            name: "a C7 model with the camunda package",
            xml: C7,
            uris: [CAMUNDA_URI],
            missing: undefined,
        },
        {
            name: "a C8 model with the zeebe package",
            xml: C8,
            uris: [ZEEBE_URI],
            missing: undefined,
        },
        { name: "an untagged model", xml: UNTAGGED, uris: [], missing: undefined },
        { name: "unreadable XML", xml: "<not-bpmn", uris: [], missing: undefined },
    ])("names the engine for $name: $missing", ({ xml, uris, missing }) => {
        expect(missingEngineModdle(xml, uris)).toBe(missing);
    });
});

describe("missingEngineModdleWarning", () => {
    it("names the engine, its package and the feature that adds it", () => {
        expect(missingEngineModdleWarning("c8")).toBe(
            'this model targets Camunda 8, but the surface has no "zeebe" moddle package ' +
                "(http://camunda.org/schema/zeebe/1.0), so it cannot read or edit the model's " +
                "engine properties; add the camunda8() feature",
        );
    });
});

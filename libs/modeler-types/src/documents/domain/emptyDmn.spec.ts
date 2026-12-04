import { describe, expect, it } from "vitest";

import { getLatestVersion } from "../../engine/domain/engineVersions";
import { EMPTY_DMN_DIAGRAM } from "./emptyDmn";

const CAMUNDA_DMN_NAMESPACE_URI = "http://camunda.org/schema/1.0/dmn";

function startTagOf(localName: string): string {
    const startTag = new RegExp(`<${localName}\\s[^>]*>`).exec(EMPTY_DMN_DIAGRAM)?.[0];
    if (startTag === undefined) {
        throw new Error(`no <${localName}> start tag in the scaffold`);
    }
    return startTag;
}

describe("EMPTY_DMN_DIAGRAM", () => {
    it("starts with the XML declaration", () => {
        expect(EMPTY_DMN_DIAGRAM.split("\n", 1)[0]).toBe('<?xml version="1.0" encoding="UTF-8"?>');
    });

    it("ends with one newline after the root element, as dmn-js exports it", () => {
        expect(EMPTY_DMN_DIAGRAM.endsWith("</definitions>\n")).toBe(true);
    });

    it.each([
        {
            behaviour: "declares the camunda namespace its extension attributes use",
            element: "definitions",
            attribute: `xmlns:camunda="${CAMUNDA_DMN_NAMESPACE_URI}"`,
        },
        {
            behaviour: "declares the platform version a new Camunda 7 BPMN file gets",
            element: "definitions",
            attribute: `modeler:executionPlatformVersion="${getLatestVersion("c7")}"`,
        },
        {
            behaviour: "sets the history time-to-live a Camunda 7 engine requires to deploy",
            element: "decision",
            attribute: 'camunda:historyTimeToLive="180"',
        },
    ])("$behaviour", ({ element, attribute }) => {
        expect(startTagOf(element)).toContain(attribute);
    });
});

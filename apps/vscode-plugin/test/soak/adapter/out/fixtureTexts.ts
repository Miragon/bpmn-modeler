import { readFile } from "node:fs/promises";

import { BpmnModdle } from "bpmn-moddle";
import camundaDescriptor from "camunda-bpmn-moddle/resources/camunda.json" with { type: "json" };

import { generateLargeC7Model, largeModelPresets } from "../../../../../../scripts/perf/largeBpmnModel.mjs";
import type { FixtureProfile } from "../../domain/fixtureCatalog";

/**
 * Our editor's export is bpmn-js's `saveXML({ format: true })`, which is
 * moddle's `toXML` with the Camunda descriptor. The generator's own text
 * orders Camunda attributes otherwise, so our first edit would rewrite nearly
 * every task line and collide with any peer change.
 */
export async function asOurEditorWritesIt(xml: string): Promise<string> {
    const moddle = new BpmnModdle({ camunda: camundaDescriptor });
    const { rootElement, warnings } = await moddle.fromXML(xml);
    if (warnings.length > 0) throw new Error(`the generated model has ${warnings.length} parse warnings`);
    return (await moddle.toXML(rootElement, { format: true })).xml;
}

/** The fixture's text as the room starts with it. */
export async function fixtureTextOf(profile: FixtureProfile): Promise<string> {
    if (profile.source.kind === "file") {
        return readFile(new URL(`../../fixtures/processes/${profile.fileName}`, import.meta.url), "utf8");
    }
    return asOurEditorWritesIt(generateLargeC7Model(largeModelPresets[profile.source.preset]).xml);
}

import { readFile } from "node:fs/promises";

import { BpmnModdle } from "bpmn-moddle";
import camundaDescriptor from "camunda-bpmn-moddle/resources/camunda.json" with { type: "json" };

import {
    generateLargeC7Model,
    largeModelPresets,
} from "../../../../../../scripts/perf/largeBpmnModel.mjs";
import type { FixtureProfile } from "../../domain/fixtureCatalog";

interface DiagramElement {
    readonly $type: string;
    readonly bpmnElement?: { readonly $type: string };
    isMarkerVisible?: boolean;
}

interface Definitions {
    readonly diagrams: readonly {
        readonly plane: { readonly planeElement: readonly DiagramElement[] };
    }[];
}

/**
 * Our editor's export is bpmn-js's `saveXML({ format: true })`: moddle's
 * `toXML` with the Camunda descriptor, of the definitions as bpmn-js's import
 * left them. The import shows the marker of an exclusive gateway whose shape
 * does not say; nothing else of it changes this model. Any difference would
 * be rewritten by our first edit, on lines a peer's change may touch too, and
 * the crossing would read as a loss.
 */
export async function asOurEditorWritesIt(xml: string): Promise<string> {
    const moddle = new BpmnModdle({ camunda: camundaDescriptor });
    const { rootElement, warnings } = await moddle.fromXML(xml);
    if (warnings.length > 0)
        throw new Error(`the generated model has ${warnings.length} parse warnings`);
    for (const { plane } of (rootElement as unknown as Definitions).diagrams) {
        for (const shape of plane.planeElement) {
            if (
                shape.bpmnElement?.$type === "bpmn:ExclusiveGateway" &&
                shape.isMarkerVisible === undefined
            ) {
                shape.isMarkerVisible = true;
            }
        }
    }
    return (await moddle.toXML(rootElement, { format: true })).xml;
}

/** The fixture's text as the room starts with it. */
export async function fixtureTextOf(profile: FixtureProfile): Promise<string> {
    if (profile.source.kind === "file") {
        return readFile(
            new URL(`../../fixtures/processes/${profile.fileName}`, import.meta.url),
            "utf8",
        );
    }
    return asOurEditorWritesIt(generateLargeC7Model(largeModelPresets[profile.source.preset]).xml);
}

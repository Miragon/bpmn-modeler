import { describe, expect, it } from "vitest";

import { CrossingMergeTrials } from "../../../../../../libs/modeler-core/src/editorSession/service/CrossingMergeTrials";
import { BpmnCrossingEditRules } from "../../../../../../libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/BpmnCrossingEditRules";
import { ModdleBpmnTextParser } from "../../../../../../libs/modeler-core/src/modeler/bpmn/adapter/out/moddle/ModdleBpmnTextParser";
import {
    holdsElement,
    inputParameterNameIn,
    isDiagramText,
    nameIn,
    renameIn,
    shapeBoundsIn,
    shapeIdsIn,
    withInputParameter,
} from "../../domain/bpmnTextFacts";
import { FIXTURE_NAMES, FIXTURE_PROFILES } from "../../domain/fixtureCatalog";
import { MECHANISM_B_BYTES } from "../../domain/scenarioCatalog";
import { withoutElement } from "../../service/testing/deletedElement";
import { asOurEditorWritesIt, fixtureTextOf } from "./fixtureTexts";

describe("fixtureTextOf", () => {
    it.each(FIXTURE_NAMES)(
        "gives %s a diagram whose roles the scenarios can read and change",
        async (name) => {
            const profile = FIXTURE_PROFILES[name];
            const text = await fixtureTextOf(profile);
            const { ours, peers, undoTarget, followUp } = profile.elements;
            expect(isDiagramText(text)).toBe(true);
            for (const id of [ours, peers, undoTarget, followUp]) {
                expect(shapeBoundsIn(text, id), id).not.toBeNull();
            }
            for (const id of [ours, peers]) expect(nameIn(text, id), id).not.toBeNull();
            expect(nameIn(renameIn(text, peers, "Renamed"), peers)).toBe("Renamed");
        },
    );

    it("generates large-500 above designIQ's 192 KiB, with 500 shapes, the same each time", async () => {
        const profile = FIXTURE_PROFILES["large-500"];
        const text = await fixtureTextOf(profile);
        expect(new TextEncoder().encode(text).length).toBeGreaterThan(MECHANISM_B_BYTES);
        expect(shapeIdsIn(text)).toHaveLength(500);
        expect(await fixtureTextOf(profile)).toBe(text);
    });

    it("shows the marker of every exclusive gateway, as bpmn-js's import sets it", async () => {
        const text = await fixtureTextOf(FIXTURE_PROFILES["large-500"]);
        const gatewayShapes = [
            ...text.matchAll(/<bpmndi:BPMNShape [^>]*bpmnElement="gw_[^"]*"[^>]*>/g),
        ];
        expect(gatewayShapes).toHaveLength(90);
        for (const [shape] of gatewayShapes) expect(shape).toContain('isMarkerVisible="true"');
    });

    it("writes large-500 so that writing it again changes nothing", async () => {
        const text = await fixtureTextOf(FIXTURE_PROFILES["large-500"]);
        expect(await asOurEditorWritesIt(text)).toBe(text);
    });

    // panel-list-item-typing adds it through the peer; our editor's first edit must not rewrite those lines.
    it("adds an input parameter to large-500's task as our editor writes it", async () => {
        const profile = FIXTURE_PROFILES["large-500"];
        const { ours } = profile.elements;
        const text = withInputParameter(await fixtureTextOf(profile), ours, "carrier", "DHL");
        expect(inputParameterNameIn(text, ours)).toBe("carrier");
        expect(await asOurEditorWritesIt(text)).toBe(text);
    });
});

describe("the wide edit of a fixture", () => {
    it.each(FIXTURE_NAMES)(
        "is taken apart by the host, which keeps one deletion of %s",
        async (name) => {
            const profile = FIXTURE_PROFILES[name];
            const { clashing, deleted, neighbour, primer } = profile.wideEdit;
            const base = renameIn(await fixtureTextOf(profile), primer, "Primer");
            const ours = withoutElement(withoutElement(base, clashing), deleted);
            const theirs = renameIn(renameIn(base, clashing, "Peer"), neighbour, "Near");
            expect(await asOurEditorWritesIt(ours)).toBe(ours);
            const trials = new CrossingMergeTrials({
                rules: new BpmnCrossingEditRules(new ModdleBpmnTextParser()),
            });

            const merge = await trials.admittedMerge({ base, ours, theirs }, undefined);

            expect(merge).toMatchObject({ kind: "merged", without: { partRefused: "sameLines" } });
            const merged = merge.kind === "merged" ? merge.text : "";
            expect(holdsElement(merged, deleted)).toBe(false);
            expect([nameIn(merged, clashing), nameIn(merged, neighbour)]).toEqual(["Peer", "Near"]);
            expect(trials.cost).toMatchObject({ attempts: 1, unitsTried: 2 });
        },
    );
});

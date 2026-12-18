import { describe, expect, it } from "vitest";

import {
    type CrossingCounts,
    criteriaViolations,
    type ElementMergeCounts,
    elementMergeViolations,
} from "./crossingCriteria";

const MET: CrossingCounts = {
    made: 28,
    kept: 20,
    superseded: 3,
    lost: 5,
    sameLost: 4,
    adjacentLost: 1,
    differentLost: 0,
    silentLost: 0,
    coveredLost: 2,
    peerLost: 0,
    partial: 0,
    phantom: 0,
    canvasDrift: 0,
    importErrors: 0,
    pageErrors: 0,
    undoRevertsPeer: 0,
    crossings: 12,
    labelsDisplaced: 0,
    labelsResized: 0,
    labelsUnmatched: 0,
    labelsMissing: 0,
    farLabels: 0,
};

describe("criteriaViolations", () => {
    it("passes a run with losses of the same element only, each told", () => {
        expect(criteriaViolations(MET)).toEqual([]);
    });

    it("names each count above its criterion", () => {
        expect(criteriaViolations({ ...MET, differentLost: 1, silentLost: 2 })).toEqual([
            "silentLost 2 > 0 (C1: no silent loss)",
            "differentLost 1 > 0 (C2: no lost edit of a different element)",
        ]);
    });

    it("reads counts without a criterion as reported only", () => {
        expect(criteriaViolations({ ...MET, coveredLost: 9, sameLost: 9 })).toEqual([]);
    });

    it("reports the merged labels bpmn-js would lay elsewhere without a criterion", () => {
        expect(
            criteriaViolations({
                ...MET,
                labelsDisplaced: 3,
                labelsResized: 2,
                labelsUnmatched: 1,
                labelsMissing: 1,
                farLabels: 1,
            }),
        ).toEqual([]);
    });

    it("takes other criteria", () => {
        expect(criteriaViolations(MET, { coveredLost: { max: 0, why: "#3077" } })).toEqual([
            "coveredLost 2 > 0 (#3077)",
        ]);
    });
});

describe("elementMergeViolations", () => {
    const CLEAN: ElementMergeCounts = {
        elementMergeLabelsOff: 0,
        elementMergeNotJudged: 0,
        propertiesLost: 0,
        propertiesMixed: 0,
        deleteModifyWritten: 0,
    };

    it("passes a run whose element merge lays every label as bpmn-js and loses nothing", () => {
        expect(elementMergeViolations(CLEAN)).toEqual([]);
    });

    it("names a label off the play, a property lost or mixed and a written delete against a change", () => {
        expect(
            elementMergeViolations({
                elementMergeLabelsOff: 1,
                elementMergeNotJudged: 2,
                propertiesLost: 3,
                propertiesMixed: 4,
                deleteModifyWritten: 5,
            }),
        ).toEqual([
            "elementMergeLabelsOff 1 > 0 (every label the element merge writes lies where bpmn-js lays it)",
            "elementMergeNotJudged 2 > 0 (every label the element merge writes is judged against the play)",
            "propertiesLost 3 > 0 (no property edit of an element both changed is lost without a notice)",
            "propertiesMixed 4 > 0 (no property both changed holds neither side's value)",
            "deleteModifyWritten 5 > 0 (a delete against a change of the same element is refused)",
        ]);
    });
});

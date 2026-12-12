import { describe, expect, it } from "vitest";

import { classifyTry } from "./tryClassification";
import type { TryObservation } from "./tryObservation";
import { TryRecords } from "./tryRecord";

const SMALL = "<bpmn:definitions>small</bpmn:definitions>";
const LARGE = `<bpmn:definitions>${"x".repeat(200)}</bpmn:definitions>`;
const MAX_TEXT_BYTES = 100;

function observation(overrides: Partial<TryObservation> = {}): TryObservation {
    return {
        scenario: "label-typing",
        tryIndex: 0,
        startedAt: 0,
        endedAt: 1,
        roomText: LARGE,
        document: { text: LARGE, isDirty: false },
        tabDirty: false,
        canvas: { shapes: 500, containerArea: 1, overlays: [] },
        notices: [],
        ourLog: [],
        rendererLog: [],
        pageErrors: [],
        followUp: "landed",
        documentTimeline: [{ at: 5, text: LARGE }],
        ...overrides,
    };
}

const recordOf = (observed: TryObservation) =>
    new TryRecords({ maxTextBytes: MAX_TEXT_BYTES }).recordOf(observed, classifyTry(observed))
        .observation;

describe("TryRecords", () => {
    it("keeps texts below the limit", () => {
        const small = observation({
            roomText: SMALL,
            document: { text: SMALL, isDirty: false },
            documentTimeline: [{ at: 5, text: SMALL }],
        });
        expect(recordOf(small)).toEqual(small);
    });

    it("keeps only the sizes of a clean try's large texts", () => {
        expect(recordOf(observation())).toMatchObject({
            roomText: { bytes: LARGE.length },
            document: { bytes: LARGE.length, isDirty: false, equalsRoom: true },
            documentTimeline: [{ at: 5, bytes: LARGE.length }],
        });
    });

    it("tells a document that differs from the room by its size alone", () => {
        const document = { text: `${LARGE}\n`, isDirty: false };
        const record = new TryRecords({ maxTextBytes: MAX_TEXT_BYTES }).recordOf(
            observation({ document }),
            { ...classifyTry(observation()), diverged: false },
        );
        expect(record.observation.document).toEqual({
            bytes: LARGE.length + 1,
            isDirty: false,
            equalsRoom: false,
        });
    });

    it("keeps every text of a notable try", () => {
        const lost = observation({ local: { made: true, landed: false } });
        expect(recordOf(lost)).toEqual(lost);
    });

    it("counts bytes, not characters", () => {
        const umlauts = `<bpmn:definitions>${"ä".repeat(60)}</bpmn:definitions>`;
        expect(
            recordOf(
                observation({ roomText: umlauts, document: { text: umlauts, isDirty: false } }),
            ).roomText,
        ).toEqual({
            bytes: umlauts.length + 60,
        });
    });

    it("keeps every text of a scenario's first notable tries only", () => {
        const records = new TryRecords({ maxTextBytes: MAX_TEXT_BYTES, notableWithTexts: 2 });
        const lost = (scenario: TryObservation["scenario"], tryIndex: number) =>
            observation({ scenario, tryIndex, local: { made: true, landed: false } });
        const roomTexts = [
            lost("label-typing", 0),
            lost("label-typing", 1),
            lost("label-typing", 2),
            lost("panel-typing", 0),
        ].map((observed) => records.recordOf(observed, classifyTry(observed)).observation.roomText);
        expect(roomTexts).toEqual([LARGE, LARGE, { bytes: LARGE.length }, LARGE]);
    });

    it("counts a clean try that only started unclean as no notable one", () => {
        const records = new TryRecords({ maxTextBytes: MAX_TEXT_BYTES, notableWithTexts: 1 });
        const started = observation({
            uncleanStart: { reason: "a dirty document", leftDirty: true },
        });
        expect(records.recordOf(started, classifyTry(started)).observation.roomText).toEqual({
            bytes: LARGE.length,
        });
        const lost = observation({ local: { made: true, landed: false } });
        expect(records.recordOf(lost, classifyTry(lost)).observation.roomText).toBe(LARGE);
    });
});

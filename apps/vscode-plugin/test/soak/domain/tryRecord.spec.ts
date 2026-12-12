import { describe, expect, it } from "vitest";

import { classifyTry } from "./tryClassification";
import type { TryObservation } from "./tryObservation";
import { tryRecordOf } from "./tryRecord";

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
    tryRecordOf(observed, classifyTry(observed), MAX_TEXT_BYTES).observation;

describe("tryRecordOf", () => {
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
        const record = tryRecordOf(
            observation({ document }),
            { ...classifyTry(observation()), diverged: false },
            MAX_TEXT_BYTES,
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
});

import { describe, expect, it } from "vitest";

import {
    type DiffPanePlane,
    type DiffPanePlaneEvent,
    INITIAL_DIFF_PANE_PLANE,
    nextDiffPanePlane,
    OPENING_PLANE,
} from "./diffPanePlane";

function run(...events: DiffPanePlaneEvent[]) {
    let plane: DiffPanePlane = INITIAL_DIFF_PANE_PLANE;
    let planeToEnter: string | undefined;
    for (const event of events) {
        ({ plane, planeToEnter } = nextDiffPanePlane(plane, event));
    }
    return { plane, planeToEnter };
}

const shown = (planeId: string): DiffPanePlaneEvent => ({ kind: "shown", planeId });
const entered = (planeId: string, found: boolean): DiffPanePlaneEvent => ({
    kind: "entered",
    planeId,
    found,
});
const together: DiffPanePlaneEvent = { kind: "together" };
const imported: DiffPanePlaneEvent = { kind: "imported" };

describe("nextDiffPanePlane", () => {
    it("opens on the opening plane, shared with the partner", () => {
        expect(INITIAL_DIFF_PANE_PLANE).toStrictEqual({
            shown: OPENING_PLANE,
            wanted: OPENING_PLANE,
            missing: false,
        });
    });

    it("shares the plane the pane shows itself or the user entered", () => {
        expect(run(entered("Sub_2", false), shown("Sub_1")).plane).toStrictEqual({
            shown: "Sub_1",
            wanted: "Sub_1",
            missing: false,
        });
    });

    it("enters the partner's plane its version has", () => {
        expect(run(entered("Sub_1", true)).plane).toStrictEqual({
            shown: "Sub_1",
            wanted: "Sub_1",
            missing: false,
        });
    });

    it("keeps its own plane and notes the partner's as missing when its version lacks it", () => {
        expect(run(shown("Sub_1"), entered("Sub_2", false)).plane).toStrictEqual({
            shown: "Sub_1",
            wanted: "Sub_2",
            missing: true,
        });
    });

    it("shares the plane it shows again once a step or Show all brings the panes together", () => {
        expect(run(shown("Sub_1"), entered("Sub_2", false), together).plane).toStrictEqual({
            shown: "Sub_1",
            wanted: "Sub_1",
            missing: false,
        });
    });

    describe("after a changed file is imported, which opens the opening plane", () => {
        it("stays on the opening plane the panes share", () => {
            expect(run(imported)).toStrictEqual({
                plane: INITIAL_DIFF_PANE_PLANE,
                planeToEnter: undefined,
            });
        });

        it("enters the plane the panes share again", () => {
            expect(run(shown("Sub_1"), imported)).toStrictEqual({
                plane: { shown: OPENING_PLANE, wanted: "Sub_1", missing: false },
                planeToEnter: "Sub_1",
            });
        });

        it.each([
            ["the opening plane", []],
            ["another sub-process", [shown("Sub_1")]],
        ])(
            "enters the partner's plane it lacked, not %s it showed instead",
            (_shownInstead, before: DiffPanePlaneEvent[]) => {
                const afterImport = run(...before, entered("Sub_2", false), imported);

                expect(afterImport.planeToEnter).toBe("Sub_2");
                expect(nextDiffPanePlane(afterImport.plane, entered("Sub_2", true))).toStrictEqual({
                    plane: { shown: "Sub_2", wanted: "Sub_2", missing: false },
                });
                expect(nextDiffPanePlane(afterImport.plane, entered("Sub_2", false))).toStrictEqual(
                    { plane: { shown: OPENING_PLANE, wanted: "Sub_2", missing: true } },
                );
            },
        );
    });
});

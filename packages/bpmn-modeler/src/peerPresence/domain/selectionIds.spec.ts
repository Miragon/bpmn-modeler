import { describe, expect, it } from "vitest";

import { MAX_SHARED_SELECTION, selectionIds } from "./selectionIds";

const PROCESS = { id: "Process_1" };
const SUB_PROCESS_PLANE = { id: "SubProcess_1_plane" };
const START = { id: "StartEvent_1", parent: PROCESS };
const START_LABEL = { id: "StartEvent_1_label", parent: PROCESS, labelTarget: START };
const FLOW = { id: "Flow_1", parent: PROCESS };
const FLOW_LABEL = { id: "Flow_1_label", parent: PROCESS, labelTarget: FLOW };
const SUB_PROCESS = { id: "SubProcess_1", parent: PROCESS };
const INNER_TASK = { id: "Task_Inner", parent: SUB_PROCESS_PLANE };

describe("selectionIds", () => {
    it.each<[what: string, selected: Parameters<typeof selectionIds>[0], ids: string[]]>([
        ["names shapes and connections by their own id", [START, FLOW], ["StartEvent_1", "Flow_1"]],
        ["names nothing for nothing selected", [], []],
        ["names a label as its element", [START_LABEL, FLOW_LABEL], ["StartEvent_1", "Flow_1"]],
        [
            "names an element once when its label is selected too",
            [START, START_LABEL],
            ["StartEvent_1"],
        ],
        ["names a collapsed sub-process, never its plane", [SUB_PROCESS], ["SubProcess_1"]],
        ["names an element of an opened plane", [INNER_TASK], ["Task_Inner"]],
        ["leaves out the plane the view shows", [SUB_PROCESS_PLANE, INNER_TASK], ["Task_Inner"]],
        ["leaves out the process", [PROCESS], []],
        [
            "leaves out an element that was just removed",
            [{ ...FLOW, parent: null }, START],
            ["StartEvent_1"],
        ],
    ])("%s", (_what, selected, ids) => {
        expect(selectionIds(selected)).toEqual(ids);
    });

    it("shares no more ids than designIQ passes on", () => {
        expect(MAX_SHARED_SELECTION).toBe(50);
        const tasks = Array.from({ length: MAX_SHARED_SELECTION + 1 }, (_, index) => ({
            id: `Task_${index}`,
            parent: PROCESS,
        }));

        expect(selectionIds(tasks)).toEqual(
            tasks.slice(0, MAX_SHARED_SELECTION).map(({ id }) => id),
        );
    });
});

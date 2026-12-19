import { describe, expect, it } from "vitest";

import {
    type HeldSearch,
    type ReimportedSearch,
    type SearchAfterImport,
    searchAcrossImport,
} from "./searchAcrossImport";

const HELD: HeldSearch = {
    query: "Check",
    preselectedId: "Task_CheckStock",
    rootId: "Sub_1_plane",
    selectedIds: ["Task_Ship", "Flow_1"],
};

const REIMPORTED: ReimportedSearch = {
    resultIds: ["Task_CheckOrder", "Task_CheckStock"],
    rootIds: ["Process_1", "Sub_1_plane"],
    elementIds: new Set(["Task_Ship", "Flow_1", "Task_CheckOrder", "Task_CheckStock"]),
};

describe("searchAcrossImport", () => {
    it.each<{
        name: string;
        held?: Partial<HeldSearch>;
        reimported?: Partial<ReimportedSearch>;
        expected: SearchAfterImport;
    }>([
        {
            name: "keeps the result the user moved to, the plane, the selection and the viewbox",
            expected: {
                preselectId: "Task_CheckStock",
                rootId: "Sub_1_plane",
                selectedIds: ["Task_Ship", "Flow_1"],
                restoresViewbox: true,
            },
        },
        {
            name: "moves to the first result when the peer's change took the held one out of the results",
            reimported: { resultIds: ["Task_CheckOrder"] },
            expected: {
                preselectId: "Task_CheckOrder",
                rootId: "Sub_1_plane",
                selectedIds: ["Task_Ship", "Flow_1"],
                restoresViewbox: true,
            },
        },
        {
            name: "preselects nothing when nothing matches any more",
            reimported: { resultIds: [] },
            expected: {
                preselectId: undefined,
                rootId: "Sub_1_plane",
                selectedIds: ["Task_Ship", "Flow_1"],
                restoresViewbox: true,
            },
        },
        {
            name: "preselects the first result when none was held",
            held: { preselectedId: undefined },
            expected: {
                preselectId: "Task_CheckOrder",
                rootId: "Sub_1_plane",
                selectedIds: ["Task_Ship", "Flow_1"],
                restoresViewbox: true,
            },
        },
        {
            name: "drops a selected element that is gone and keeps the rest",
            reimported: { elementIds: new Set(["Flow_1"]) },
            expected: {
                preselectId: "Task_CheckStock",
                rootId: "Sub_1_plane",
                selectedIds: ["Flow_1"],
                restoresViewbox: true,
            },
        },
        {
            name: "returns to the plane the import opens on, without the viewbox of a plane that is gone",
            reimported: { rootIds: ["Process_1"] },
            expected: {
                preselectId: "Task_CheckStock",
                rootId: "Process_1",
                selectedIds: ["Task_Ship", "Flow_1"],
                restoresViewbox: false,
            },
        },
        {
            name: "takes only a plane as the plane to return to, not an element with its id",
            reimported: { rootIds: ["Process_1"], elementIds: new Set(["Sub_1_plane"]) },
            expected: {
                preselectId: "Task_CheckStock",
                rootId: "Process_1",
                selectedIds: [],
                restoresViewbox: false,
            },
        },
        {
            name: "returns to the plane the import opens on, with the viewbox, when none was held",
            held: { rootId: undefined },
            expected: {
                preselectId: "Task_CheckStock",
                rootId: "Process_1",
                selectedIds: ["Task_Ship", "Flow_1"],
                restoresViewbox: true,
            },
        },
        {
            name: "returns to no plane when the diagram has none",
            reimported: { rootIds: [] },
            expected: {
                preselectId: "Task_CheckStock",
                rootId: undefined,
                selectedIds: ["Task_Ship", "Flow_1"],
                restoresViewbox: false,
            },
        },
    ])("$name", ({ held, reimported, expected }) => {
        expect(searchAcrossImport({ ...HELD, ...held }, { ...REIMPORTED, ...reimported })).toEqual(
            expected,
        );
    });
});

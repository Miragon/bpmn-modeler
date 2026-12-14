import { describe, expect, it } from "vitest";

import { listItemsOnPanelUpdate, type OpenListItems } from "./listItemsAcrossImport";

const KEPT: OpenListItems = {
    elementId: "Task_1",
    entryIds: ["Task_1-input-0", "Task_1-input-2"],
};

describe("the list items a panel showed open when an import cleared the diagram", () => {
    it("open again once the panel shows the same element", () => {
        expect(listItemsOnPanelUpdate(KEPT, { elementId: "Task_1", isRoot: false })).toEqual({
            kind: "reopen",
            entryIds: ["Task_1-input-0", "Task_1-input-2"],
        });
    });

    it("open again on the root when the panel showed the root", () => {
        const root: OpenListItems = { elementId: "Process_1", entryIds: ["Process_1-input-0"] };

        expect(listItemsOnPanelUpdate(root, { elementId: "Process_1", isRoot: true })).toEqual({
            kind: "reopen",
            entryIds: ["Process_1-input-0"],
        });
    });

    it("wait while the import shows the root, before the selection comes back", () => {
        expect(listItemsOnPanelUpdate(KEPT, { elementId: "Process_1", isRoot: true })).toEqual({
            kind: "wait",
        });
    });

    it("are forgotten once the panel shows another element", () => {
        expect(listItemsOnPanelUpdate(KEPT, { elementId: "Task_2", isRoot: false })).toEqual({
            kind: "forget",
        });
    });

    it("are forgotten when the panel shows several elements", () => {
        expect(listItemsOnPanelUpdate(KEPT, { elementId: undefined, isRoot: false })).toEqual({
            kind: "forget",
        });
    });
});

import { describe, expect, it } from "vitest";

import {
    listItemsAtClear,
    listItemsOnPanelUpdate,
    type OpenListItems,
} from "./listItemsAcrossImport";

const KEPT: OpenListItems = {
    elementId: "Task_1",
    entryIds: ["Task_1-input-0", "Task_1-input-2"],
};

describe("the list items a clear keeps", () => {
    it.each([
        {
            panel: "showed one element",
            shown: "Task_1",
            open: ["Task_1-input-0"],
            notYetReopened: undefined,
            kept: { elementId: "Task_1", entryIds: ["Task_1-input-0"] },
        },
        {
            panel: "showed several elements",
            shown: undefined,
            open: ["Task_1-input-0"],
            notYetReopened: undefined,
            kept: undefined,
        },
        {
            panel: "showed no list item open",
            shown: "Task_1",
            open: [],
            notYetReopened: undefined,
            kept: undefined,
        },
        {
            panel: "had not yet opened again those of the import before",
            shown: "Task_1",
            open: ["Task_1-input-2"],
            notYetReopened: KEPT,
            kept: { elementId: "Task_1", entryIds: ["Task_1-input-2", "Task_1-input-0"] },
        },
        {
            panel: "had not yet opened again those of another element",
            shown: "Task_2",
            open: [],
            notYetReopened: KEPT,
            kept: undefined,
        },
    ])("when the panel $panel", ({ shown, open, notYetReopened, kept }) => {
        expect(listItemsAtClear(shown, open, notYetReopened)).toEqual(kept);
    });
});

describe("the list items a panel showed open when an import cleared the diagram", () => {
    it.each([
        {
            update: "the same element",
            kept: KEPT,
            shown: { elementId: "Task_1", isRoot: false, importDone: true },
            step: { kind: "reopen", entryIds: ["Task_1-input-0", "Task_1-input-2"] },
        },
        {
            update: "the root the panel showed",
            kept: { elementId: "Process_1", entryIds: ["Process_1-input-0"] },
            shown: { elementId: "Process_1", isRoot: true, importDone: true },
            step: { kind: "reopen", entryIds: ["Process_1-input-0"] },
        },
        {
            update: "the root, before the selection comes back",
            kept: KEPT,
            shown: { elementId: "Process_1", isRoot: true, importDone: true },
            step: { kind: "wait" },
        },
        {
            update: "another element",
            kept: KEPT,
            shown: { elementId: "Task_2", isRoot: false, importDone: true },
            step: { kind: "forget" },
        },
        {
            update: "several elements",
            kept: KEPT,
            shown: { elementId: undefined, isRoot: false, importDone: true },
            step: { kind: "forget" },
        },
        {
            update: "another element of the old diagram, during the import",
            kept: KEPT,
            shown: { elementId: "Task_2", isRoot: false, importDone: false },
            step: { kind: "wait" },
        },
        {
            update: "the same element of the old diagram, during the import",
            kept: KEPT,
            shown: { elementId: "Task_1", isRoot: false, importDone: false },
            step: { kind: "wait" },
        },
    ])("on an update that shows $update", ({ kept, shown, step }) => {
        expect(listItemsOnPanelUpdate(kept, shown)).toEqual(step);
    });
});

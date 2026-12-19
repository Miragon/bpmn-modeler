import { describe, expect, it } from "vitest";

import {
    groupIndexesToToggle,
    hasGroupsOrScrollToRestore,
    openGroupIndexes,
    type PropertiesPanelUiState,
} from "./propertiesPanelUiState";

describe("properties-panel UI state rules", () => {
    it("toggles every group whose expansion differs from the saved one", () => {
        expect(groupIndexesToToggle([true, false, false, true], [1, 3])).toEqual([0, 1]);
    });

    it("keeps the panel's default expansion without a saved list", () => {
        expect(groupIndexesToToggle([true, false], undefined)).toEqual([]);
    });

    it("collapses every open group for an empty saved list", () => {
        expect(groupIndexesToToggle([true, false, true], [])).toEqual([0, 2]);
    });

    it("lists the open groups by position", () => {
        expect(openGroupIndexes([false, true, true])).toEqual([1, 2]);
    });

    it.each<[PropertiesPanelUiState | undefined, boolean]>([
        [undefined, false],
        [{ panelVisible: true }, false],
        [{ expandedGroupIndexes: [] }, true],
        [{ expandedGroupIndexes: [0] }, true],
        [{ panelScroll: 0 }, true],
    ])("restores groups or scroll for %j: %s", (saved, expected) => {
        expect(hasGroupsOrScrollToRestore(saved)).toBe(expected);
    });
});

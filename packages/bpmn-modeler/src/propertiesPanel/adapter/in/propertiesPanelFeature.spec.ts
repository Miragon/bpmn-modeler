import { describe, expect, it } from "vitest";
import { CustomGroupsModule } from "@miragon/bpmn-modeler-properties-panel/customGroups/CustomGroupsRegistry";
import { EditingLockPanelModule } from "@miragon/bpmn-modeler-properties-panel/editingLock/EditingLockProvider";
import { ModeFilterModule } from "@miragon/bpmn-modeler-properties-panel/modeFilter/ModeFilterProvider";
import { PanelListItemsCarryModule } from "@miragon/bpmn-modeler-properties-panel/viewState/panelListItemsCarry";

import { propertiesPanel } from "./propertiesPanelFeature";

describe("propertiesPanel", () => {
    const parent = document.createElement("div");
    const feelPopupContainer = document.createElement("div");

    it("registers the panel root, the mode filter, the editing lock, the list item carry and the custom groups for any panel", () => {
        expect(propertiesPanel({ parent })).toMatchObject({
            id: "propertiesPanel",
            modules: [
                { propertiesPanelRoot: ["value", parent] },
                ModeFilterModule,
                EditingLockPanelModule,
                PanelListItemsCarryModule,
                CustomGroupsModule,
            ],
            requires: ["propertiesPanel"],
        });
    });

    it("hands the panel its parent, the FEEL popup container and the mode", () => {
        expect(propertiesPanel({ parent, feelPopupContainer, mode: "design" }).config).toEqual({
            propertiesPanel: { parent, feelPopupContainer },
            propertiesPanelMode: "design",
        });
    });

    it("renders FEEL popups into the panel's parent without a container of their own", () => {
        // toBe: toMatchObject would accept any value against an element, which has no own keys.
        const { propertiesPanel: config } = propertiesPanel({ parent }).config as {
            propertiesPanel: { feelPopupContainer?: unknown };
        };
        expect(config.feelPopupContainer).toBe(parent);
    });
});

import { describe, expect, it } from "vitest";
import NeutralPropertiesProviderModule from "@miragon/bpmn-modeler-properties-panel/provider/index";
import PropertiesPanelModule from "@miragon/bpmn-modeler-properties-panel/render/index";

import { neutralPanel } from "./neutralPanelFeature";

describe("neutralPanel", () => {
    it("registers the forked panel, then its plain-BPMN provider, and requires the panel's parent", () => {
        expect(neutralPanel()).toEqual({
            id: "neutralPanel",
            modules: [PropertiesPanelModule, NeutralPropertiesProviderModule],
            requires: ["propertiesPanelRoot"],
        });
    });
});

import { describe, expect, it } from "vitest";
import {
    NeutralPropertiesProviderModule,
    PropertiesPanelModule,
} from "@miragon/bpmn-modeler-properties-panel";

import { neutralPanel } from "./neutralPanelFeature";

describe("neutralPanel", () => {
    it("registers the forked panel, then its plain-BPMN provider", () => {
        expect(neutralPanel()).toEqual({
            id: "neutralPanel",
            modules: [PropertiesPanelModule, NeutralPropertiesProviderModule],
        });
    });
});

import OutlineModule from "bpmn-js/lib/features/outline";
import TokenSimulationViewerModule from "bpmn-js-token-simulation/lib/viewer";
import ContextPadModule from "diagram-js/lib/features/context-pad";
import MinimapModule from "diagram-js-minimap";
import { describe, expect, it, vi } from "vitest";

import type { BpmnFeature } from "../../kernel/domain/bpmnFeature";
import { MinimapToggleToolModule } from "../../minimap/adapter/in/minimapToggleTool";
import { SimulateIslandModule } from "../../tokenSimulation/adapter/in/simulateIsland";
import { SimulationControlsModule } from "../../tokenSimulation/adapter/in/simulationControls";
import type { ViewerOptions } from "../../viewer/port/publicApi";
import { viewerCapabilities } from "./viewerCapabilities";
import { viewerFeatures } from "./viewerFeatures";

const container = document.createElement("div");
const parent = document.createElement("aside");

function featuresOf(options: ViewerOptions = {}): BpmnFeature[] {
    return viewerFeatures(container, options, viewerCapabilities(options));
}

function idsOf(options: ViewerOptions = {}): string[] {
    return featuresOf(options).map(({ id }) => id);
}

function featureOf(id: string, options: ViewerOptions = {}): BpmnFeature {
    const feature = featuresOf(options).find((candidate) => candidate.id === id);
    if (!feature) {
        throw new Error(`no feature "${id}"`);
    }
    return feature;
}

const READONLY = ["outline", "minimap", "tokenSimulation", "peerPresence"];

describe("viewerFeatures", () => {
    it("lists the readonly chrome and the caller's last", () => {
        expect(idsOf()).toEqual([...READONLY, "caller"]);
    });

    it("adds the neutral panel and its placement for a given parent", () => {
        expect(idsOf({ propertiesPanel: { parent } })).toEqual([
            ...READONLY,
            "neutralPanel",
            "propertiesPanel",
            "caller",
        ]);
    });

    it("renders the panel in the given parent, with FEEL popups inside the canvas container", () => {
        const config = featureOf("propertiesPanel", { propertiesPanel: { parent } }).config as {
            propertiesPanel: { parent: unknown; feelPopupContainer: unknown };
        };
        // toBe: toEqual compares DOM nodes with isEqualNode, so two empty elements match.
        expect(config.propertiesPanel.parent).toBe(parent);
        expect(config.propertiesPanel.feelPopupContainer).toBe(container);
    });

    it("adds model navigation after the panel, for the one capability a viewer takes", () => {
        const modelNavigation = { openReference: vi.fn() };

        expect(idsOf({ propertiesPanel: { parent }, capabilities: { modelNavigation } })).toEqual([
            ...READONLY,
            "neutralPanel",
            "propertiesPanel",
            "modelNavigation",
            "caller",
        ]);
    });

    it("brings diagram-js's context pad with model navigation, which NavigatedViewer lacks", () => {
        const modelNavigation = { openReference: vi.fn() };

        const navigation = featureOf("modelNavigation", { capabilities: { modelNavigation } });

        expect(navigation.modules[0]).toBe(ContextPadModule);
        expect(navigation.modules).toHaveLength(2);
    });

    it("lists no capability for a caller that passes null", () => {
        const capabilities = null as unknown as ViewerOptions["capabilities"];

        expect(idsOf({ capabilities })).toEqual([...READONLY, "caller"]);
    });

    it("shows selection and hover, which NavigatedViewer leaves out", () => {
        expect(featureOf("outline")).toEqual({ id: "outline", modules: [OutlineModule] });
    });

    it("starts with the minimap closed", () => {
        expect(featureOf("minimap")).toEqual({
            id: "minimap",
            modules: [MinimapModule, MinimapToggleToolModule],
            config: { minimap: { open: false } },
        });
    });

    it("simulates tokens without the modeling service a viewer lacks", () => {
        expect(featureOf("tokenSimulation")).toEqual({
            id: "tokenSimulation",
            modules: [TokenSimulationViewerModule, SimulateIslandModule, SimulationControlsModule],
        });
    });

    it("hands the caller's modules and moddle extensions to the last feature", () => {
        const module = { callerProbe: ["value", "caller"] };
        const acme = { prefix: "acme", uri: "http://acme.example/bpmn" };

        expect(
            featureOf("caller", { additionalModules: [module], moddleExtensions: { acme } }),
        ).toEqual({ id: "caller", modules: [module], moddleExtensions: { acme } });
    });
});

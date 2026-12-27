import MinimapModule from "diagram-js-minimap";
import { describe, expect, it, vi } from "vitest";

import type { DesignerOptions } from "../../design/port/publicApi";
import type { BpmnFeature } from "../../kernel/domain/bpmnFeature";
import { MinimapToggleToolModule } from "../../minimap/adapter/in/minimapToggleTool";
import { designerCapabilities } from "./designerCapabilities";
import { designerFeatures } from "./designerFeatures";

const container = document.createElement("div");
const parent = document.createElement("div");

// As `createDesigner` lists them, with the host's capabilities where the designer has them.
function featuresOf(options: Partial<DesignerOptions> = {}): BpmnFeature[] {
    const designerOptions: DesignerOptions = { propertiesPanel: { parent }, ...options };
    return designerFeatures(container, designerOptions, designerCapabilities(designerOptions));
}

function idsOf(options: Partial<DesignerOptions> = {}): string[] {
    return featuresOf(options).map(({ id }) => id);
}

function featureOf(id: string, options: Partial<DesignerOptions> = {}): BpmnFeature {
    const feature = featuresOf(options).find((candidate) => candidate.id === id);
    if (!feature) {
        throw new Error(`no feature "${id}"`);
    }
    return feature;
}

const EDITING = [
    "i18n",
    "neutralPanel",
    "propertiesPanel",
    "createAppendAnything",
    "appendMenu",
    "popupMenuAnnotations",
    "flowNavigation",
    "layout",
    "elementIds",
    "minimap",
    "tokenSimulation",
    "lint",
    "outsideChangeMarks",
    "peerPresence",
];

describe("designerFeatures", () => {
    it("lists the engine-free editing features, native copy-paste and the caller's last", () => {
        expect(idsOf()).toEqual([...EDITING, "nativeCopyPaste", "caller"]);
    });

    it("adds the capabilities after lint and the clipboard bridge after native copy-paste", () => {
        const capabilities = {
            modelNavigation: { openReference: vi.fn() },
            definitionSearch: { search: vi.fn(async () => []) },
        };
        const clipboard = { bridge: { requestClipboard: vi.fn(), writeClipboard: vi.fn() } };

        expect(idsOf({ capabilities, clipboard })).toEqual([
            ...EDITING,
            "modelNavigation",
            "definitionSearch",
            "nativeCopyPaste",
            "clipboard",
            "caller",
        ]);
    });

    it("lists no capability for a caller that passes null", () => {
        const capabilities = null as unknown as DesignerOptions["capabilities"];

        expect(idsOf({ capabilities })).toEqual([...EDITING, "nativeCopyPaste", "caller"]);
    });

    it("renders the panel in the given parent, with FEEL popups inside the canvas container", () => {
        const config = featureOf("propertiesPanel").config as {
            propertiesPanel: { parent: unknown; feelPopupContainer: unknown };
        };
        // toBe: toEqual compares DOM nodes with isEqualNode, so two empty elements match.
        expect(config.propertiesPanel.parent).toBe(parent);
        expect(config.propertiesPanel.feelPopupContainer).toBe(container);
    });

    it("starts with the minimap closed", () => {
        expect(featureOf("minimap")).toEqual({
            id: "minimap",
            modules: [MinimapModule, MinimapToggleToolModule],
            config: { minimap: { open: false } },
        });
    });

    it("registers no lint module without the linting option, and never nudges to add one", async () => {
        // The nudge fires once per module instance, so only a fresh one shows whether it would.
        vi.resetModules();
        const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
        const fresh = await import("./designerFeatures");

        const lint = fresh
            .designerFeatures(container, { propertiesPanel: { parent } }, [])
            .find(({ id }) => id === "lint");

        expect(lint?.modules).toEqual([]);
        expect(info).not.toHaveBeenCalled();
        info.mockRestore();
    });

    it("builds the lint module for Design, without an engine", () => {
        const lintModule = { lintProbe: ["value", "lint"] };
        const createLintModule = vi.fn(() => lintModule);
        const onLintResults = vi.fn();
        const onLintingToggled = vi.fn();

        const lint = featureOf("lint", {
            linting: { module: { createLintModule } } as unknown as DesignerOptions["linting"],
            onLintResults,
            onLintingToggled,
        });

        expect(lint.modules).toEqual([lintModule]);
        expect(createLintModule).toHaveBeenCalledWith(
            { tier: "in-page", engine: undefined, mode: "design", config: undefined },
            { onLintResults, onLintingToggled },
        );
    });

    it("hands the caller's modules and moddle extensions to the last feature", () => {
        const module = { callerProbe: ["value", "caller"] };
        const acme = { prefix: "acme", uri: "http://acme.example/bpmn" };

        expect(
            featureOf("caller", { additionalModules: [module], moddleExtensions: { acme } }),
        ).toEqual({ id: "caller", modules: [module], moddleExtensions: { acme } });
    });
});

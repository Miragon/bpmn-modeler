import { describe, expect, it, vi } from "vitest";
import { type Engine, UnsupportedEngineError } from "@miragon/bpmn-modeler-types";

import { modelerOnlyFeatures } from "../../testing/presetPins";
import type { FeatureEntry } from "../../kernel/port/bpmnSurface";
import type { CreateModelerOptions } from "../../modeler/port/publicApi";
import { canvasBasics, editingTools, engineBasics } from "./editingSegments";
import { hostCapabilities } from "./hostCapabilities";
import { modelerFeatures } from "./modelerFeatures";

const container = document.createElement("div");
const parent = document.createElement("div");

const capabilities = {
    modelNavigation: { openReference: vi.fn() },
    codeLink: { navigateToImplementation: vi.fn(), syncActivities: vi.fn() },
    definitionSearch: { search: vi.fn(async () => []) },
    scripting: { openScriptEditor: vi.fn(), scriptSourceChanged: vi.fn() },
};
const clipboard = { bridge: { requestClipboard: vi.fn(), writeClipboard: vi.fn() } };

const VARIANTS: readonly [label: string, options: Partial<CreateModelerOptions>][] = [
    ["the defaults", {}],
    [
        "capabilities, clipboard and the caller's modules",
        {
            capabilities,
            clipboard,
            additionalModules: [{ probe: ["value", 1] }],
            moddleExtensions: { acme: { prefix: "acme" } },
        },
    ],
];

async function idsOf(entries: readonly FeatureEntry[]): Promise<string[]> {
    return (await Promise.all(entries)).map(({ id }) => id);
}

function optionsFor(engine: Engine, options: Partial<CreateModelerOptions>): CreateModelerOptions {
    return { engine, propertiesPanel: { parent }, linting: false, ...options };
}

describe.each(["c7", "c8"] as const)("editing segments (%s)", (engine) => {
    it.each(VARIANTS)(
        "flatten with copy as image, template icons and element templates to modelerFeatures, for %s",
        async (_label, variant) => {
            const options = optionsFor(engine, variant);
            const [copyAsImage, templateIcons, elementTemplates] = await idsOf(
                modelerOnlyFeatures(engine),
            );

            expect([copyAsImage, templateIcons, elementTemplates]).toEqual([
                "copyAsImage",
                "templateIcons",
                "elementTemplates",
            ]);
            expect(await idsOf(modelerFeatures(container, options))).toEqual([
                ...(await idsOf(canvasBasics())),
                copyAsImage,
                ...(await idsOf(engineBasics(options))),
                templateIcons,
                elementTemplates,
                ...(await idsOf(editingTools(container, options, hostCapabilities(options)))),
            ]);
        },
    );

    it("hold neither copy as image, template icons nor element templates", async () => {
        const options = optionsFor(engine, { capabilities, clipboard });
        const ids = await idsOf([
            ...canvasBasics(),
            ...engineBasics(options),
            ...editingTools(container, options, hostCapabilities(options)),
        ]);

        expect(ids).not.toContain("copyAsImage");
        expect(ids).not.toContain("templateIcons");
        expect(ids).not.toContain("elementTemplates");
    });

    it("leave the host capabilities to the caller, so a client without them bundles none", async () => {
        const options = optionsFor(engine, { capabilities, clipboard });
        const withCapabilities = await idsOf(hostCapabilities(options));

        expect(withCapabilities.length).toBeGreaterThan(0);
        const ids = await idsOf(editingTools(container, options, []));
        for (const id of withCapabilities) {
            expect(ids).not.toContain(id);
        }
    });
});

describe("editing tools' properties panel", () => {
    const popupContainer = document.createElement("div");

    it.each([
        ["inside the canvas container by default", undefined, container],
        ["in the caller's popup container", popupContainer, popupContainer],
    ])("opens FEEL popups %s", async (_label, feelPopupContainer, expected) => {
        const options = optionsFor("c8", { propertiesPanel: { parent, feelPopupContainer } });
        const features = await Promise.all(editingTools(container, options, []));
        const panel = features.find(({ id }) => id === "propertiesPanel");

        const config = panel?.config?.propertiesPanel as Record<string, unknown> | undefined;

        expect(config?.parent).toBe(parent);
        expect(config?.feelPopupContainer).toBe(expected);
    });
});

describe("editing segments for an unknown engine", () => {
    const options = optionsFor("c9" as Engine, {});

    it("throw before building any feature", () => {
        expect(() => engineBasics(options)).toThrow(UnsupportedEngineError);
        expect(() => editingTools(container, options, [])).toThrow(UnsupportedEngineError);
        expect(() => hostCapabilities(options)).toThrow(UnsupportedEngineError);
        expect(() => modelerFeatures(container, options)).toThrow(UnsupportedEngineError);
    });
});

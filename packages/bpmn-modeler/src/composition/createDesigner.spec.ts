import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * The factory's wiring and failure contract (#1495), without a live bpmn-js
 * instance. The runtime contract runs against real bpmn-js in
 * `designerContract.browser.spec.ts` (see docs/adr/testing.md#test-environments);
 * type-level conformance stays in `publicApi.spec.ts`.
 */

const mocks = vi.hoisted(() => ({
    setLanguage: vi.fn(),
    buildSurface: vi.fn(),
    designerFeatures: vi.fn(),
    over: vi.fn(),
}));

vi.mock("@miragon/bpmn-modeler-i18n", () => ({ i18n: { setLanguage: mocks.setLanguage } }));
vi.mock("bpmn-js/lib/Modeler", () => ({ default: class Modeler {} }));
vi.mock("./createSurface", () => ({ buildSurface: mocks.buildSurface }));
vi.mock("./presets/designerFeatures", () => ({ designerFeatures: mocks.designerFeatures }));
vi.mock("./presets/bpmnDesigner", () => ({ bpmnDesignerOver: mocks.over }));

import Modeler from "bpmn-js/lib/Modeler";
import type { DesignerOptions } from "../design/port/publicApi";
import type { BpmnFeature } from "../kernel/domain/bpmnFeature";
import { templateIcons } from "../templateIcons/adapter/in/templateIconsFeature";
import { createDesigner } from "./createDesigner";
import type { SurfacePluginOptions } from "./presets/surfacePluginOptions";

const SURFACE = { surface: true };
const FEATURES: BpmnFeature[] = [{ id: "i18n", modules: [] }];

function options(extra: Partial<DesignerOptions> = {}): DesignerOptions {
    return { propertiesPanel: { parent: document.createElement("aside") }, locale: "de", ...extra };
}

function arrange(features: BpmnFeature[] = FEATURES) {
    const designer = { destroy: vi.fn() };
    mocks.designerFeatures.mockReturnValue(features);
    mocks.buildSurface.mockResolvedValue(SURFACE);
    mocks.over.mockResolvedValue(designer);
    return designer;
}

afterEach(() => {
    vi.resetAllMocks();
});

describe("createDesigner", () => {
    it("rejects, rather than throws, when its options cannot be built into features", async () => {
        mocks.designerFeatures.mockImplementation(() => {
            throw new TypeError("no properties panel");
        });

        let returned: Promise<unknown> | undefined;
        expect(() => {
            returned = createDesigner(document.createElement("main"), options());
        }).not.toThrow();
        await expect(returned).rejects.toThrow("no properties panel");
    });

    it("hands an in-repo caller's add-ons, warning sink and lost-edit sink to the kernel", async () => {
        arrange();
        const addOn = { id: "acme", modules: [] };
        const onWarning = vi.fn();
        const opts: DesignerOptions & SurfacePluginOptions = options();
        const onEditLost = vi.fn();
        Object.assign(opts, { plugins: [addOn], onWarning, onEditLost });

        await createDesigner(document.createElement("main"), opts);

        expect(mocks.buildSurface.mock.calls[0]?.[1]).toMatchObject({
            plugins: [addOn],
            onWarning,
            onEditLost,
        });
    });

    it("builds an editing surface without a mode from the designer's features", async () => {
        arrange();
        const container = document.createElement("main");
        const onError = vi.fn();
        const opts = options({ theme: "dark", onError });

        await createDesigner(container, opts);

        expect(mocks.designerFeatures).toHaveBeenCalledWith(container, opts, [templateIcons()]);
        expect(mocks.buildSurface).toHaveBeenCalledWith(container, {
            base: Modeler,
            features: FEATURES,
            extraRoots: [opts.propertiesPanel.parent],
            theme: "dark",
            reportMissingEngineModdle: false,
            onError,
        });
        expect(mocks.over).toHaveBeenCalledWith(SURFACE, opts);
    });

    it("sets the locale and returns the designer", async () => {
        const designer = arrange();

        await expect(createDesigner(document.createElement("main"), options())).resolves.toBe(
            designer,
        );
        expect(mocks.setLanguage).toHaveBeenCalledWith("de");
        expect(designer.destroy).not.toHaveBeenCalled();
    });

    it("leaves the page's language alone without a locale", async () => {
        arrange();

        await createDesigner(document.createElement("main"), options({ locale: undefined }));

        expect(mocks.setLanguage).not.toHaveBeenCalled();
    });

    it("rejects a moddle prefix that two keys carry, as moddle does", async () => {
        const acme = { prefix: "acme", uri: "a" };
        arrange([
            {
                id: "caller",
                modules: [],
                moddleExtensions: { acme, other: { ...acme, uri: "b" } },
            },
        ]);

        await expect(createDesigner(document.createElement("main"), options())).rejects.toThrow(
            "package with prefix <acme> already defined",
        );
        expect(mocks.buildSurface).not.toHaveBeenCalled();
    });

    it("rejects with the surface's own error when it fails to build", async () => {
        arrange();
        const error = new Error("construction boom");
        mocks.buildSurface.mockRejectedValue(error);

        await expect(createDesigner(document.createElement("main"), options())).rejects.toBe(error);
        expect(mocks.over).not.toHaveBeenCalled();
    });

    it("destroys and rejects with the original error when setting the locale fails", async () => {
        const designer = arrange();
        const error = new Error("locale boom");
        mocks.setLanguage.mockImplementation(() => {
            throw error;
        });

        await expect(createDesigner(document.createElement("main"), options())).rejects.toBe(error);
        expect(designer.destroy).toHaveBeenCalledOnce();
    });

    it("surfaces the original error even when destroy also throws", async () => {
        const designer = arrange();
        const error = new Error("locale boom");
        mocks.setLanguage.mockImplementation(() => {
            throw error;
        });
        designer.destroy.mockImplementation(() => {
            throw new Error("teardown failure");
        });

        await expect(createDesigner(document.createElement("main"), options())).rejects.toBe(error);
        expect(designer.destroy).toHaveBeenCalledOnce();
    });
});

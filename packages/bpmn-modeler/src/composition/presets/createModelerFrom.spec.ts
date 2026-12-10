import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    setLanguage: vi.fn(),
    buildSurface: vi.fn(),
    over: vi.fn(),
    calls: [] as string[],
    impls: {} as Record<string, () => void>,
}));

vi.mock("@miragon/bpmn-modeler-i18n", () => ({ i18n: { setLanguage: mocks.setLanguage } }));
vi.mock("bpmn-js/lib/Modeler", () => ({ default: class Modeler {} }));
vi.mock("../createSurface", () => ({ buildSurface: mocks.buildSurface }));
vi.mock("./bpmnModeler", () => ({ bpmnModelerOver: mocks.over }));

import Modeler from "bpmn-js/lib/Modeler";
import type { FeatureEntry } from "../../kernel/port/bpmnSurface";
import { createModelerFrom } from "./createModelerFrom";

function fakeModeler() {
    const step = (name: string) =>
        vi.fn(() => {
            mocks.calls.push(name);
            mocks.impls[name]?.();
        });
    return {
        setElementTemplates: step("setElementTemplates"),
        setSettings: step("setSettings"),
        destroy: step("destroy"),
    };
}

const SURFACE = { surface: true };
const engineFeature = { id: "camunda7", modules: [] };
const callerFeature = { id: "caller", modules: [] };

function options(extra: object = {}) {
    return {
        engine: "c7",
        propertiesPanel: { parent: document.createElement("aside") },
        elementTemplates: [{}],
        settings: {},
        locale: "de",
        ...extra,
    } as never;
}

let features: FeatureEntry[] = [];

function createModeler(container: HTMLElement, opts: never) {
    return createModelerFrom(container, opts, features);
}

function arrange(entries: unknown[] = [Promise.resolve(engineFeature), callerFeature]) {
    const modeler = fakeModeler();
    features = entries as FeatureEntry[];
    mocks.buildSurface.mockResolvedValue(SURFACE);
    mocks.over.mockResolvedValue(modeler);
    mocks.setLanguage.mockImplementation(() => mocks.calls.push("setLanguage"));
    return modeler;
}

afterEach(() => {
    mocks.impls = {};
    mocks.calls.length = 0;
    vi.resetAllMocks();
});

describe("createModelerFrom", () => {
    it("hands an in-repo caller's add-ons to the kernel as its plugins", async () => {
        arrange();
        const addOn = { id: "acme", modules: [] };

        await createModeler(document.createElement("main"), options({ plugins: [addOn] }));

        expect(mocks.buildSurface.mock.calls[0]?.[1]).toMatchObject({ plugins: [addOn] });
    });

    it("hands an in-repo caller's lost-edit sink to the kernel", async () => {
        arrange();
        const onEditLost = vi.fn();

        await createModeler(document.createElement("main"), options({ onEditLost }));

        expect(mocks.buildSurface.mock.calls[0]?.[1]).toMatchObject({ onEditLost });
    });

    it("builds the surface from the resolved features and the options", async () => {
        arrange();
        const container = document.createElement("main");
        const onModeChanged = vi.fn();
        const onWarning = vi.fn();
        const onError = vi.fn();
        const opts = options({
            mode: "design",
            theme: "dark",
            handleGlobalEscape: true,
            onModeChanged,
            onWarning,
            onError,
        });

        await createModeler(container, opts);

        expect(mocks.buildSurface).toHaveBeenCalledWith(container, {
            base: Modeler,
            features: [engineFeature, callerFeature],
            mode: "design",
            extraRoots: [
                (opts as { propertiesPanel: { parent: HTMLElement } }).propertiesPanel.parent,
            ],
            theme: "dark",
            reportMissingEngineModdle: false,
            handleGlobalEscape: true,
            onWarning,
            onError,
            onModeChanged,
        });
        expect(mocks.over).toHaveBeenCalledWith(container, SURFACE, opts);
    });

    it("defaults to implement mode", async () => {
        arrange();

        await createModeler(document.createElement("main"), options());

        expect(mocks.buildSurface.mock.calls[0][1]).toMatchObject({ mode: "implement" });
    });

    it("applies templates, settings and locale in that order and returns the modeler", async () => {
        const modeler = arrange();

        const handle = await createModeler(document.createElement("main"), options());

        expect(handle).toBe(modeler);
        expect(mocks.calls).toEqual(["setElementTemplates", "setSettings", "setLanguage"]);
        expect(mocks.setLanguage).toHaveBeenCalledWith("de");
    });

    it("leaves the page's language alone without a locale", async () => {
        arrange();

        await createModeler(
            document.createElement("main"),
            options({ locale: undefined, elementTemplates: undefined, settings: undefined }),
        );

        expect(mocks.calls).toEqual([]);
    });

    it("rejects with a failed engine chunk's own error and builds nothing", async () => {
        const chunkError = new Error("chunk failed");
        arrange([Promise.reject(chunkError), callerFeature]);

        await expect(createModeler(document.createElement("main"), options())).rejects.toBe(
            chunkError,
        );
        expect(mocks.buildSurface).not.toHaveBeenCalled();
    });

    it("rejects a moddle prefix that two keys carry, as moddle does", async () => {
        const camunda = { prefix: "camunda", uri: "a" };
        arrange([
            { id: "camunda7", modules: [], moddleExtensions: { camunda } },
            { id: "caller", modules: [], moddleExtensions: { mine: { ...camunda, uri: "b" } } },
        ]);

        await expect(createModeler(document.createElement("main"), options())).rejects.toThrow(
            "package with prefix <camunda> already defined",
        );
        expect(mocks.buildSurface).not.toHaveBeenCalled();
    });

    it.each(["setElementTemplates", "setSettings"])(
        "destroys and rejects with the original error when %s fails",
        async (step) => {
            const modeler = arrange();
            const error = new Error(`${step} boom`);
            mocks.impls[step] = () => {
                throw error;
            };

            await expect(createModeler(document.createElement("main"), options())).rejects.toBe(
                error,
            );
            expect(modeler.destroy).toHaveBeenCalledOnce();
        },
    );

    it("surfaces the original error even when destroy also throws", async () => {
        const modeler = arrange();
        const error = new Error("locale boom");
        mocks.setLanguage.mockImplementation(() => {
            throw error;
        });
        mocks.impls.destroy = () => {
            throw new Error("teardown failure");
        };

        await expect(createModeler(document.createElement("main"), options())).rejects.toBe(error);
        expect(modeler.destroy).toHaveBeenCalledOnce();
    });
});

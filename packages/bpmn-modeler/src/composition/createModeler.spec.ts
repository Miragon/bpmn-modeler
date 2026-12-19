import { afterEach, describe, expect, it, vi } from "vitest";
import { UnsupportedEngineError } from "@miragon/bpmn-modeler-types";

const mocks = vi.hoisted(() => ({
    createModelerFrom: vi.fn(),
    modelerFeatures: vi.fn(),
}));

vi.mock("./presets/createModelerFrom", () => ({ createModelerFrom: mocks.createModelerFrom }));
vi.mock("./presets/modelerFeatures", () => ({ modelerFeatures: mocks.modelerFeatures }));

import { createModeler } from "./createModeler";

const options = {
    engine: "c7",
    propertiesPanel: { parent: document.createElement("aside") },
} as never;

afterEach(() => {
    vi.resetAllMocks();
});

describe("createModeler", () => {
    it("builds the modeler from the modeler's feature list", async () => {
        const container = document.createElement("main");
        const features = [{ id: "camunda7", modules: [] }];
        const modeler = { modeler: true };
        mocks.modelerFeatures.mockReturnValue(features);
        mocks.createModelerFrom.mockResolvedValue(modeler);

        await expect(createModeler(container, options)).resolves.toBe(modeler);
        expect(mocks.modelerFeatures).toHaveBeenCalledWith(container, options);
        expect(mocks.createModelerFrom).toHaveBeenCalledWith(container, options, features);
    });

    it("rejects an unknown engine before it builds anything", async () => {
        mocks.modelerFeatures.mockImplementation(() => {
            throw new UnsupportedEngineError("c9");
        });

        await expect(createModeler(document.createElement("main"), options)).rejects.toBeInstanceOf(
            UnsupportedEngineError,
        );
        expect(mocks.createModelerFrom).not.toHaveBeenCalled();
    });
});

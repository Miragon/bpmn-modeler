import { describe, expect, it } from "vitest";

import type { BpmnFeature } from "../kernel/domain/bpmnFeature";
import { assembleModules, type DiModule } from "./diModuleAssembly";
import { configLeaves, optionDelta, type SurfacePins } from "./presetPinText";
import { removalDelta } from "./presetPins";

class Shared {}
class Kept {}
class Dropped {}

const shared: DiModule = { shared: ["type", Shared] };
const kept: DiModule = { kept: ["type", Kept], __init__: ["kept"] };
const dropped: DiModule = {
    __depends__: [shared],
    dropped: ["type", Dropped],
    __init__: ["dropped"],
};

function pinsOf(modules: readonly DiModule[], config: object = {}): SurfacePins {
    return {
        assembly: assembleModules(modules),
        config: configLeaves(config),
        moddlePackages: [],
        surfaceMode: new Map(),
    };
}

describe("removalDelta", () => {
    it("prints what optionDelta prints for a list without the features", async () => {
        const feature: BpmnFeature = {
            id: "dropped",
            modules: [dropped],
            config: { popupMenu: { defaultTab: { id: "bpmn" } } },
        };
        const full = pinsOf([shared, dropped, kept], {
            popupMenu: { defaultTab: { id: "bpmn" } },
            keyboard: { bind: true },
        });
        const without = pinsOf([shared, kept], { keyboard: { bind: true } });

        const removal = await removalDelta([Promise.resolve(feature)], without);

        expect(removal).toEqual(optionDelta(full, without));
        expect(removal).toEqual([
            "modules:",
            "- dropped=type(Dropped) init[dropped]",
            "providers:",
            "- dropped: type(Dropped)",
            "__init__:",
            "- dropped",
            "config:",
            '- popupMenu.defaultTab.id: "bpmn"',
        ]);
    });

    it("prints nothing for features whose modules the kept list holds", async () => {
        const without = pinsOf([shared, kept]);

        expect(await removalDelta([{ id: "shared", modules: [shared] }], without)).toEqual([]);
    });
});

// Pins Orca's Implement list as the preset pins hold the modeler's, built with Orca's options.
import { afterEach, describe, expect, it } from "vitest";
import { createModeler, type CreateModelerOptions } from "@miragon/bpmn-modeler";
import * as lintModule from "@miragon/bpmn-modeler/lint";
import {
    afterPaint,
    modelerOnlyFeatures,
    mountWithPanel,
    optionDelta,
    overridesOf,
    pinsOfSurface,
    removalDelta,
    removeMounts,
    renderPins,
} from "@miragon/bpmn-modeler/testing";
import { createModelerFrom } from "@miragon/bpmn-modeler/unpublished";

import { implementFeatures } from "./implementFeatures";
import { memoryClipboard } from "./memoryClipboard";

type Engine = "c7" | "c8";
type Build = typeof createModeler;

const bridge = memoryClipboard();
const ROLES = new Map<object, string>([[bridge, "clipboard bridge"]]);

const orcaBuild: Build = (container, options) =>
    createModelerFrom(container, options, implementFeatures(container, options));

async function pinsOf(build: Build, engine: Engine) {
    const { container, panel } = mountWithPanel();
    const options: CreateModelerOptions = {
        engine,
        mode: "implement",
        clipboard: { bridge },
        propertiesPanel: { parent: panel },
        linting: { module: lintModule },
    };
    const surface = await build(container, options);
    try {
        return pinsOfSurface(surface, ROLES);
    } finally {
        await afterPaint();
        surface.destroy();
    }
}

describe.each(["c7", "c8"] as const)("Orca's Implement list (%s)", (engine) => {
    afterEach(removeMounts);

    it("pins the module order, winning providers, __init__ order, config and moddle", async () => {
        const pins = await pinsOf(orcaBuild, engine);

        await expect(renderPins(`Orca's Implement list (${engine})`, pins)).toMatchFileSnapshot(
            `./__snapshots__/implement-${engine}.txt`,
        );
    });

    it("is createModeler's list without copy as image and the element templates, nothing moved or added", async () => {
        const modeler = await pinsOf(createModeler, engine);
        const orca = await pinsOf(orcaBuild, engine);
        const delta = optionDelta(modeler, orca);

        expect(delta).not.toEqual([]);
        expect(delta).toEqual(await removalDelta(modelerOnlyFeatures(engine), orca));
        expect(overridesOf(orca.assembly)).toEqual(overridesOf(modeler.assembly));
    });
});

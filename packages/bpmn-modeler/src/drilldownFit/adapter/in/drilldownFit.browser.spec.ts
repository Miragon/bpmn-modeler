import Modeler from "bpmn-js/lib/Modeler";
import NavigatedViewer from "bpmn-js/lib/NavigatedViewer";
import { afterEach, describe, expect, it } from "vitest";

import { createSurface } from "../../../composition/createSurface";
import { COLLAPSED_SUBPROCESS_BEFORE_XML } from "../../../diff/__fixtures__/collapsedSubprocessDiff";
import type { BpmnFeature } from "../../../kernel/domain/bpmnFeature";
import { mountCanvas, removeMounts, settleObserver } from "../../../testing/surfaceMount";
import { drilldownFit } from "./drilldownFitFeature";

interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

interface PlaneCanvas {
    viewbox(): Box;
    setRootElement(root: unknown): void;
}

// The sub-process plane's content spans x 1800–2736, far from where the top plane sits.
const INNER_TASK = { x: 2100, y: 2000, width: 100, height: 80 };

function shows(viewbox: Box, shape: Box): boolean {
    return (
        viewbox.x <= shape.x &&
        viewbox.y <= shape.y &&
        viewbox.x + viewbox.width >= shape.x + shape.width &&
        viewbox.y + viewbox.height >= shape.y + shape.height
    );
}

async function viewboxAfterDrillingIn(
    features: BpmnFeature[],
    base: typeof Modeler | typeof NavigatedViewer,
): Promise<Box> {
    const surface = await createSurface(mountCanvas(), { base, features });
    await surface.loadDiagram(COLLAPSED_SUBPROCESS_BEFORE_XML);
    await settleObserver();
    const canvas = surface.getService<PlaneCanvas>("canvas");
    const elementRegistry = surface.getService<{ get(id: string): unknown }>("elementRegistry");

    canvas.setRootElement(elementRegistry.get("Main_Subprocess_plane"));
    const viewbox = canvas.viewbox();
    surface.destroy();
    return viewbox;
}

const BASES = [
    ["modeler", Modeler],
    ["viewer", NavigatedViewer],
] as const;

describe.each(BASES)("drilldownFit on the %s base", (_name, base) => {
    afterEach(removeMounts);

    it("shows a sub-process plane's content the first time the user drills into it", async () => {
        expect(shows(await viewboxAfterDrillingIn([drilldownFit()], base), INNER_TASK)).toBe(true);
    });

    it("is what brings the content into view: without it the plane opens elsewhere", async () => {
        expect(shows(await viewboxAfterDrillingIn([], base), INNER_TASK)).toBe(false);
    });
});

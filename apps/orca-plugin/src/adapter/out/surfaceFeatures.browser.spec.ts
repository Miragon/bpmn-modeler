// Orca's Design and View lists: the published presets' lists without the host capabilities.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDesigner, type DesignerOptions } from "@miragon/bpmn-modeler/design";
import * as lintModule from "@miragon/bpmn-modeler/lint";
import {
    afterPaint,
    mountWithPanel,
    pinsOfSurface,
    removeMounts,
    renderPins,
} from "@miragon/bpmn-modeler/testing";
import { createViewer, type ViewerOptions } from "@miragon/bpmn-modeler/viewer";

import { createDesignModeler } from "./designFeatures";
import { memoryClipboard } from "./memoryClipboard";
import { createViewModeler } from "./viewFeatures";

const bridge = memoryClipboard();
const ROLES = new Map<object, string>([[bridge, "clipboard bridge"]]);

// What a host with a workspace would hand over; Orca's builders must leave it out.
const modelNavigation = {
    openReference: vi.fn(),
} as unknown as NonNullable<DesignerOptions["capabilities"]>["modelNavigation"];
const definitionSearch = {
    search: vi.fn(async () => []),
} as unknown as NonNullable<DesignerOptions["capabilities"]>["definitionSearch"];

async function pinsOf<Options>(
    build: (container: HTMLElement, options: Options) => Promise<{ destroy(): void }>,
    optionsFor: (panel: HTMLElement) => Options,
) {
    const { container, panel } = mountWithPanel();
    const surface = await build(container, optionsFor(panel));
    try {
        // Rendered, so instance details such as the minimap's id do not count.
        return renderPins("surface", pinsOfSurface(surface as never, ROLES));
    } finally {
        await afterPaint();
        surface.destroy();
    }
}

describe("Orca's surface lists without host capabilities", () => {
    afterEach(removeMounts);

    it("builds Design as the published designer does without capabilities, even when handed them", async () => {
        const orcaOptions = (panel: HTMLElement): DesignerOptions => ({
            clipboard: { bridge },
            propertiesPanel: { parent: panel },
            linting: { module: lintModule },
        });

        const orca = await pinsOf(createDesignModeler, (panel) => ({
            ...orcaOptions(panel),
            capabilities: { modelNavigation, definitionSearch },
        }));
        const published = await pinsOf(createDesigner, orcaOptions);

        expect(orca).toEqual(published);
    });

    it("builds View as the published viewer does without capabilities, even when handed them", async () => {
        const orcaOptions = (panel: HTMLElement): ViewerOptions => ({
            propertiesPanel: { parent: panel },
        });

        const orca = await pinsOf(createViewModeler, (panel) => ({
            ...orcaOptions(panel),
            capabilities: { modelNavigation },
        }));
        const published = await pinsOf(createViewer, orcaOptions);

        expect(orca).toEqual(published);
    });

    it("lists more modules in the published designer once it gets the capabilities", async () => {
        const published = await pinsOf(createDesigner, (panel) => ({
            propertiesPanel: { parent: panel },
            capabilities: { modelNavigation, definitionSearch },
        }));
        const orca = await pinsOf(createDesignModeler, (panel) => ({
            propertiesPanel: { parent: panel },
            capabilities: { modelNavigation, definitionSearch },
        }));

        expect(orca).not.toEqual(published);
    });
});

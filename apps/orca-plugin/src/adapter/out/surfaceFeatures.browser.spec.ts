// Orca's Design and View lists: the published presets' lists without the host capabilities and the template icons.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDesigner, type DesignerOptions } from "@miragon/bpmn-modeler/design";
import * as lintModule from "@miragon/bpmn-modeler/lint";
import {
    afterPaint,
    mountWithPanel,
    optionDelta,
    pinsOfSurface,
    removalDelta,
    removeMounts,
    renderPins,
    viewerAndDesignerOnlyFeatures,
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

async function rawPinsOf<Options>(
    build: (container: HTMLElement, options: Options) => Promise<{ destroy(): void }>,
    optionsFor: (panel: HTMLElement) => Options,
) {
    const { container, panel } = mountWithPanel();
    const surface = await build(container, optionsFor(panel));
    try {
        return pinsOfSurface(surface as never, ROLES);
    } finally {
        await afterPaint();
        surface.destroy();
    }
}

async function pinsOf<Options>(
    build: (container: HTMLElement, options: Options) => Promise<{ destroy(): void }>,
    optionsFor: (panel: HTMLElement) => Options,
) {
    // Rendered, so instance details such as the minimap's id do not count.
    return renderPins("surface", await rawPinsOf(build, optionsFor));
}

/** Orca's surface differs from the published one only by the features Orca's bundle leaves out. */
async function expectPublishedWithoutOrcaDropped<Options>(
    orcaBuild: (container: HTMLElement, options: Options) => Promise<{ destroy(): void }>,
    orcaOptions: (panel: HTMLElement) => Options,
    publishedBuild: (container: HTMLElement, options: Options) => Promise<{ destroy(): void }>,
    publishedOptions: (panel: HTMLElement) => Options,
) {
    const orca = await rawPinsOf(orcaBuild, orcaOptions);
    const published = await rawPinsOf(publishedBuild, publishedOptions);

    expect(optionDelta(published, orca)).toEqual(
        await removalDelta(viewerAndDesignerOnlyFeatures(), orca),
    );
}

describe("Orca's surface lists without host capabilities", () => {
    afterEach(removeMounts);

    it("builds Design as the published designer does without capabilities and template icons, even when handed them", async () => {
        const orcaOptions = (panel: HTMLElement): DesignerOptions => ({
            clipboard: { bridge },
            propertiesPanel: { parent: panel },
            linting: { module: lintModule },
        });

        await expectPublishedWithoutOrcaDropped(
            createDesignModeler,
            (panel) => ({
                ...orcaOptions(panel),
                capabilities: { modelNavigation, definitionSearch },
            }),
            createDesigner,
            orcaOptions,
        );
    });

    it("builds View as the published viewer does without capabilities and template icons, even when handed them", async () => {
        const orcaOptions = (panel: HTMLElement): ViewerOptions => ({
            propertiesPanel: { parent: panel },
        });

        await expectPublishedWithoutOrcaDropped(
            createViewModeler,
            (panel) => ({ ...orcaOptions(panel), capabilities: { modelNavigation } }),
            createViewer,
            orcaOptions,
        );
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

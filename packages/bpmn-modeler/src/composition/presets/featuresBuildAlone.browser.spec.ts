// Each feature builds on the kernel with only stubs for the names it declares in
// `requires`: a name it injects from another feature without declaring it fails here.
import Modeler from "bpmn-js/lib/Modeler";
import NavigatedViewer from "bpmn-js/lib/NavigatedViewer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ENGINES } from "@miragon/bpmn-modeler-types";

import * as lintModule from "../../lint";

import { alignToOrigin } from "../../alignToOrigin/adapter/in/alignToOriginFeature";
import { lint } from "../../bpmnlint/adapter/in/lintFeature";
import { appendMenu } from "../../appendMenu/adapter/in/appendMenuFeature";
import { createAppendAnything } from "../../appendMenu/adapter/in/createAppendAnythingFeature";
import { clipboard } from "../../clipboard/adapter/in/clipboardFeature";
import { nativeCopyPaste } from "../../clipboard/adapter/in/nativeCopyPasteFeature";
import { codeLink } from "../../codeLink/adapter/in/codeLinkFeature";
import { copyAsImage } from "../../copyAsImage/adapter/in/copyAsImageFeature";
import { definitionSearch } from "../../definitionSearch/adapter/in/definitionSearchFeature";
import { elementIds } from "../../elementIds/adapter/in/elementIdsFeature";
import { elementTemplates } from "../../elementTemplates/adapter/in/elementTemplatesFeature";
import { camunda7 } from "../../engines/adapter/in/camunda7Feature";
import { camunda8 } from "../../engines/adapter/in/camunda8Feature";
import { executableFix } from "../../executableFix/adapter/in/executableFixFeature";
import { flowNavigation } from "../../flowNavigation/adapter/in/flowNavigationFeature";
import { grid } from "../../grid/adapter/in/gridFeature";
import { i18n } from "../../i18n/adapter/in/i18nFeature";
import { inlineScripting } from "../../inlineScripting/adapter/in/inlineScriptingFeature";
import type { BpmnFeature } from "../../kernel/domain/bpmnFeature";
import { layout } from "../../layout/adapter/in/layoutFeature";
import { minimap } from "../../minimap/adapter/in/minimapFeature";
import { modelNavigation } from "../../modelNavigation/adapter/in/modelNavigationFeature";
import { readonlyModelNavigation } from "../../modelNavigation/adapter/in/readonlyModelNavigationFeature";
import { outline } from "../../outline/adapter/in/outlineFeature";
import { popupMenuAnnotations } from "../../popupMenuAnnotations/adapter/in/popupMenuAnnotationsModule";
import { neutralPanel } from "../../propertiesPanel/adapter/in/neutralPanelFeature";
import { propertiesPanel } from "../../propertiesPanel/adapter/in/propertiesPanelFeature";
import { templateUnlinking } from "../../templateUnlinking/adapter/in/templateUnlinkingFeature";
import { readonlyTokenSimulation } from "../../tokenSimulation/adapter/in/readonlyTokenSimulationFeature";
import { tokenSimulation } from "../../tokenSimulation/adapter/in/tokenSimulationFeature";
import { transactionBoundaries } from "../../transactionBoundaries/adapter/in/transactionBoundariesFeature";
import { afterPaint, mountWithPanel, removeMounts } from "../../testing/surfaceMount";
import { createSurface } from "../createSurface";

// Answers every member with a no-op, so a stub stands in for any service's calls at construction.
function stubService(): unknown {
    const noOp = (): undefined => undefined;
    return new Proxy(noOp, {
        get: (_target, key) => (key === "then" ? undefined : noOp),
    });
}

function stubsFor({ id, requires = [] }: BpmnFeature): BpmnFeature {
    return {
        id: `stubs for ${id}`,
        modules: requires.map((name) => ({ [name]: ["value", stubService()] })),
    };
}

const bridge = { requestClipboard: vi.fn(async () => ""), writeClipboard: vi.fn() };

const FEATURES: readonly (readonly [string, () => BpmnFeature | Promise<BpmnFeature>])[] = [
    ["minimap", minimap],
    ["executableFix", executableFix],
    ["nativeCopyPaste", nativeCopyPaste],
    ["copyAsImage", copyAsImage],
    ["camunda7", camunda7],
    ["camunda8", camunda8],
    ...ENGINES.map(
        (engine) => [`elementTemplates(${engine})`, () => elementTemplates(engine)] as const,
    ),
    ["createAppendAnything", createAppendAnything],
    ...ENGINES.map(
        (engine) => [`templateUnlinking(${engine})`, () => templateUnlinking(engine)] as const,
    ),
    ["alignToOrigin", alignToOrigin],
    ["grid", grid],
    ["i18n", i18n],
    ["tokenSimulation", tokenSimulation],
    ["appendMenu", appendMenu],
    ["popupMenuAnnotations", popupMenuAnnotations],
    ["flowNavigation", flowNavigation],
    ["layout", layout],
    ["elementIds", elementIds],
    ["neutralPanel", neutralPanel],
    ["propertiesPanel", () => propertiesPanel({ parent: document.createElement("div") })],
    ["transactionBoundaries", transactionBoundaries],
    ["modelNavigation", () => modelNavigation({ openReference: vi.fn() })],
    ["codeLink", () => codeLink({ navigateToImplementation: vi.fn(), syncActivities: vi.fn() })],
    ["definitionSearch", () => definitionSearch({ search: vi.fn(async () => []) })],
    [
        "inlineScripting",
        () => inlineScripting({ openScriptEditor: vi.fn(), scriptSourceChanged: vi.fn() }),
    ],
    ["clipboard", () => clipboard({ bridge })],
    ["lint", () => lint({ linting: { module: lintModule }, engine: "c8", mode: "implement" })],
];

// The readonly variants build on the viewer base, which lacks what their editing twins rely on.
const READONLY_FEATURES: readonly (readonly [string, () => BpmnFeature])[] = [
    ["outline", outline],
    ["readonlyTokenSimulation", readonlyTokenSimulation],
    ["readonlyModelNavigation", () => readonlyModelNavigation({ openReference: vi.fn() })],
    ["minimap", minimap],
    ["neutralPanel", neutralPanel],
    ["propertiesPanel", () => propertiesPanel({ parent: document.createElement("div") })],
];

describe("each feature builds alone", () => {
    afterEach(removeMounts);

    it.each(FEATURES)("%s", async (_label, build) => {
        const feature = await build();
        const { container, panel } = mountWithPanel();

        const surface = await createSurface(container, {
            base: Modeler,
            features: [stubsFor(feature), feature],
            extraRoots: [panel],
        });

        expect(surface.base).toBe("modeler");
        await afterPaint();
        surface.destroy();
    });

    it.each(READONLY_FEATURES)("%s on the viewer base", async (_label, build) => {
        const feature = build();
        const { container, panel } = mountWithPanel();

        const surface = await createSurface(container, {
            base: NavigatedViewer,
            features: [stubsFor(feature), feature],
            extraRoots: [panel],
        });

        expect(surface.base).toBe("viewer");
        await afterPaint();
        surface.destroy();
    });

    it("fails element templates on the forked panel, which no engine renders in", async () => {
        const { container, panel } = mountWithPanel();
        await expect(
            createSurface(container, {
                base: Modeler,
                features: [neutralPanel(), await elementTemplates("c7")],
                extraRoots: [panel],
            }),
        ).rejects.toThrow('feature "elementTemplates" requires "bpmnPropertiesProvider"');
    });
});

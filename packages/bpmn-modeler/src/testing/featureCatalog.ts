/**
 * One row per feature factory, built alone on the kernel. The browser specs that
 * check a feature on its own (it builds, it stays in its roots) share these rows;
 * `featureCatalog.spec.ts` fails a factory that has none.
 */
import { vi } from "vitest";
import { ENGINES } from "@miragon/bpmn-modeler-types";

// From the fixtures: only the /lint entry may value-import the lint stack in package source.
import { lintModule } from "../__fixtures__/presetPinOptions";

import { alignToOrigin } from "../alignToOrigin/adapter/in/alignToOriginFeature";
import { appendMenu } from "../appendMenu/adapter/in/appendMenuFeature";
import { createAppendAnything } from "../appendMenu/adapter/in/createAppendAnythingFeature";
import { lint } from "../bpmnlint/adapter/in/lintFeature";
import { clipboard } from "../clipboard/adapter/in/clipboardFeature";
import { nativeCopyPaste } from "../clipboard/adapter/in/nativeCopyPasteFeature";
import { codeLink } from "../codeLink/adapter/in/codeLinkFeature";
import { copyAsImage } from "../copyAsImage/adapter/in/copyAsImageFeature";
import { definitionSearch } from "../definitionSearch/adapter/in/definitionSearchFeature";
import { drilldownFit } from "../drilldownFit/adapter/in/drilldownFitFeature";
import { elementIds } from "../elementIds/adapter/in/elementIdsFeature";
import { elementTemplates } from "../elementTemplates/adapter/in/elementTemplatesFeature";
import { camunda7 } from "../engines/adapter/in/camunda7Feature";
import { camunda8 } from "../engines/adapter/in/camunda8Feature";
import { executableFix } from "../executableFix/adapter/in/executableFixFeature";
import { flowNavigation } from "../flowNavigation/adapter/in/flowNavigationFeature";
import { grid } from "../grid/adapter/in/gridFeature";
import { i18n } from "../i18n/adapter/in/i18nFeature";
import { inlineScripting } from "../inlineScripting/adapter/in/inlineScriptingFeature";
import type { BpmnFeature } from "../kernel/domain/bpmnFeature";
import { layout } from "../layout/adapter/in/layoutFeature";
import { minimap } from "../minimap/adapter/in/minimapFeature";
import { modelNavigation } from "../modelNavigation/adapter/in/modelNavigationFeature";
import { readonlyModelNavigation } from "../modelNavigation/adapter/in/readonlyModelNavigationFeature";
import { outline } from "../outline/adapter/in/outlineFeature";
import { outsideChangeMarks } from "../outsideChangeMarks/adapter/in/outsideChangeMarksFeature";
import { peerPresence } from "../peerPresence/adapter/in/peerPresenceFeature";
import { popupMenuAnnotations } from "../popupMenuAnnotations/adapter/in/popupMenuAnnotationsFeature";
import { neutralPanel } from "../propertiesPanel/adapter/in/neutralPanelFeature";
import { propertiesPanel } from "../propertiesPanel/adapter/in/propertiesPanelFeature";
import { templateIcons } from "../templateIcons/adapter/in/templateIconsFeature";
import { templateUnlinking } from "../templateUnlinking/adapter/in/templateUnlinkingFeature";
import { readonlyTokenSimulation } from "../tokenSimulation/adapter/in/readonlyTokenSimulationFeature";
import { tokenSimulation } from "../tokenSimulation/adapter/in/tokenSimulationFeature";
import { transactionBoundaries } from "../transactionBoundaries/adapter/in/transactionBoundariesFeature";
import type { SurfaceMount } from "./surfaceMount";

export interface FeatureRow {
    readonly label: string;
    /** The exported factory the row builds. */
    readonly factory: (...args: never[]) => unknown;
    readonly build: (mount: SurfaceMount) => BpmnFeature | Promise<BpmnFeature>;
}

// Answers every member with a no-op, so a stub stands in for any service's calls at construction.
function stubService(members: Readonly<Record<string, unknown>> = {}): unknown {
    const noOp = (): undefined => undefined;
    return new Proxy(noOp, {
        get: (_target, key) =>
            key === "then" ? undefined : ((members as Record<PropertyKey, unknown>)[key] ?? noOp),
        // It answers every member, so it has every member too.
        has: (_target, key) => key !== "then",
    });
}

// A value a feature reads as a DOM node, so a proxy would break it.
const ELEMENT_STUBS: Readonly<Record<string, (mount: SurfaceMount) => HTMLElement>> = {
    propertiesPanelRoot: ({ panel }) => panel,
};

// Members of a stubbed service that a feature reads as DOM nodes.
const ELEMENT_MEMBERS: Readonly<Record<string, () => Record<string, HTMLElement>>> = {
    propertiesPanel: () => ({ _container: document.createElement("div") }),
};

/** Stands in for every name `feature` declares in `requires`, and for nothing else. */
export function stubsFor({ id, requires = [] }: BpmnFeature, mount: SurfaceMount): BpmnFeature {
    return {
        id: `stubs for ${id}`,
        modules: requires.map((name) => ({
            [name]: [
                "value",
                ELEMENT_STUBS[name]?.(mount) ?? stubService(ELEMENT_MEMBERS[name]?.()),
            ],
        })),
    };
}

function row(
    factory: FeatureRow["factory"],
    build: FeatureRow["build"] = () => (factory as () => BpmnFeature)(),
    label = factory.name,
): FeatureRow {
    return { label, factory, build };
}

const bridge = { requestClipboard: vi.fn(async () => ""), writeClipboard: vi.fn() };

const panelRow = row(propertiesPanel, ({ panel }) => propertiesPanel({ parent: panel }));
const minimapRow = row(minimap);
const gridRow = row(grid);
const i18nRow = row(i18n);
const drilldownFitRow = row(drilldownFit);
const peerPresenceRow = row(peerPresence);
const neutralPanelRow = row(neutralPanel);
const templateIconsRow = row(templateIcons);

/** Every feature on the modeler base. */
export const FEATURE_ROWS: readonly FeatureRow[] = [
    minimapRow,
    row(executableFix),
    row(nativeCopyPaste),
    row(copyAsImage),
    row(camunda7),
    row(camunda8),
    templateIconsRow,
    ...ENGINES.map((engine) =>
        row(elementTemplates, () => elementTemplates(engine), `elementTemplates(${engine})`),
    ),
    row(createAppendAnything),
    ...ENGINES.map((engine) =>
        row(templateUnlinking, () => templateUnlinking(engine), `templateUnlinking(${engine})`),
    ),
    row(alignToOrigin),
    gridRow,
    i18nRow,
    row(tokenSimulation),
    row(appendMenu),
    row(popupMenuAnnotations),
    row(flowNavigation),
    row(layout),
    row(elementIds),
    neutralPanelRow,
    panelRow,
    drilldownFitRow,
    row(outsideChangeMarks),
    peerPresenceRow,
    row(transactionBoundaries),
    row(modelNavigation, () => modelNavigation({ openReference: vi.fn() })),
    row(codeLink, () => codeLink({ navigateToImplementation: vi.fn(), syncActivities: vi.fn() })),
    row(definitionSearch, () => definitionSearch({ search: vi.fn(async () => []) })),
    row(inlineScripting, () =>
        inlineScripting({ openScriptEditor: vi.fn(), scriptSourceChanged: vi.fn() }),
    ),
    row(clipboard, () => clipboard({ bridge })),
    row(lint, () => lint({ linting: { module: lintModule }, engine: "c8", mode: "implement" })),
];

/** The readonly variants and the features that work on either base, built on the viewer base. */
export const READONLY_FEATURE_ROWS: readonly FeatureRow[] = [
    row(outline),
    row(readonlyTokenSimulation),
    row(readonlyModelNavigation, () => readonlyModelNavigation({ openReference: vi.fn() })),
    templateIconsRow,
    minimapRow,
    gridRow,
    i18nRow,
    drilldownFitRow,
    peerPresenceRow,
    neutralPanelRow,
    panelRow,
];

/** Factories that are no feature of their own: each is built only through the listed rows. */
export const COVERED_THROUGH: Readonly<Record<string, readonly string[]>> = {
    engineFeature: ["camunda7", "camunda8"],
};

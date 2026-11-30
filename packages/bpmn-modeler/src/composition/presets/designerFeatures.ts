import { appendMenu, createAppendAnything } from "../../appendMenu/adapter/in/appendMenuFeatures";
import { clipboard, nativeCopyPaste } from "../../clipboard/adapter/in/clipboardFeature";
import { definitionSearch } from "../../definitionSearch/adapter/in/definitionSearchFeature";
import type { DesignerCapabilities, DesignerOptions } from "../../design/port/publicApi";
import { elementIds } from "../../elementIds/adapter/in/elementIdsFeature";
import { flowNavigation } from "../../flowNavigation/adapter/in/flowNavigationFeature";
import { i18n } from "../../i18n/adapter/in/i18nFeature";
import type { BpmnFeature } from "../../kernel/domain/bpmnFeature";
import { layout } from "../../layout/adapter/in/layoutFeature";
import { minimap } from "../../minimap/adapter/in/minimapFeature";
import { modelNavigation } from "../../modelNavigation/adapter/in/modelNavigationFeature";
import { popupMenuAnnotations } from "../../popupMenuAnnotations/adapter/in/popupMenuAnnotationsModule";
// The designer's bundles have always carried this sheet through the panel's root entry, on top
// of design.css's copy. Dropping it moves the cascade, so it stays until each host is checked.
import "@miragon/bpmn-modeler-properties-panel/properties-panel.css";
import { neutralPanel } from "../../propertiesPanel/adapter/in/neutralPanelFeature";
import { propertiesPanel } from "../../propertiesPanel/adapter/in/propertiesPanelFeature";
import { tokenSimulation } from "../../tokenSimulation/adapter/in/tokenSimulationFeature";
import { buildLintModules } from "../lintModules";
import { callerFeature } from "./callerFeature";

function lint(options: DesignerOptions): BpmnFeature {
    return {
        id: "lint",
        modules: buildLintModules(
            options.linting,
            { engine: undefined, mode: "design" },
            { onLintResults: options.onLintResults, onLintingToggled: options.onLintingToggled },
            // Design never enabled linting implicitly, so omission needs no migration notice.
            { nudgeWhenOmitted: false },
        ),
    };
}

function capabilityFeatures({
    modelNavigation: navigation,
    definitionSearch: search,
}: DesignerCapabilities): BpmnFeature[] {
    const features: BpmnFeature[] = [];
    if (navigation) features.push(modelNavigation(navigation));
    if (search) features.push(definitionSearch(search));
    return features;
}

/**
 * `createDesigner`'s features for `createSurface`: engine-free editing on the
 * forked panel. The module pins hold the order the list flattens to.
 */
export function designerFeatures(container: HTMLElement, options: DesignerOptions): BpmnFeature[] {
    return [
        i18n(),
        neutralPanel(),
        propertiesPanel({ parent: options.propertiesPanel.parent, feelPopupContainer: container }),
        createAppendAnything(),
        appendMenu(),
        popupMenuAnnotations(),
        flowNavigation(),
        layout(),
        elementIds(),
        minimap({ open: false }),
        tokenSimulation(),
        lint(options),
        ...capabilityFeatures(options.capabilities ?? {}),
        // Registered even with a bridge: the bridge module expects to disable it.
        nativeCopyPaste(),
        ...(options.clipboard ? [clipboard(options.clipboard)] : []),
        callerFeature(options),
    ];
}

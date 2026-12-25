import { appendMenu } from "../../appendMenu/adapter/in/appendMenuFeature";
import { createAppendAnything } from "../../appendMenu/adapter/in/createAppendAnythingFeature";
import { clipboard } from "../../clipboard/adapter/in/clipboardFeature";
import { nativeCopyPaste } from "../../clipboard/adapter/in/nativeCopyPasteFeature";
import type { DesignerOptions } from "../../design/port/publicApi";
import { elementIds } from "../../elementIds/adapter/in/elementIdsFeature";
import { flowNavigation } from "../../flowNavigation/adapter/in/flowNavigationFeature";
import { i18n } from "../../i18n/adapter/in/i18nFeature";
import type { BpmnFeature } from "../../kernel/domain/bpmnFeature";
import { layout } from "../../layout/adapter/in/layoutFeature";
import { minimap } from "../../minimap/adapter/in/minimapFeature";
import { outsideChangeMarks } from "../../outsideChangeMarks/adapter/in/outsideChangeMarksFeature";
import { peerPresence } from "../../peerPresence/adapter/in/peerPresenceFeature";
import { popupMenuAnnotations } from "../../popupMenuAnnotations/adapter/in/popupMenuAnnotationsFeature";
// The designer's bundles have always carried this sheet through the panel's root entry, on top
// of design.css's copy. Dropping it moves the cascade, so it stays until each host is checked.
import "@miragon/bpmn-modeler-properties-panel/properties-panel.css";
import { neutralPanel } from "../../propertiesPanel/adapter/in/neutralPanelFeature";
import { propertiesPanel } from "../../propertiesPanel/adapter/in/propertiesPanelFeature";
import { tokenSimulation } from "../../tokenSimulation/adapter/in/tokenSimulationFeature";
import { lint } from "../../bpmnlint/adapter/in/lintFeature";
import { callerFeature } from "./callerFeature";

function lintFeature(options: DesignerOptions): BpmnFeature {
    return lint({
        linting: options.linting,
        mode: "design",
        onLintResults: options.onLintResults,
        onLintingToggled: options.onLintingToggled,
        nudgeWhenOmitted: false,
    });
}

/**
 * `createDesigner`'s features for `createSurface`: engine-free editing on the
 * forked panel, with `capabilities` (`designerCapabilities`) where the designer
 * lists them. The module pins hold the order the list flattens to.
 */
export function designerFeatures(
    container: HTMLElement,
    options: DesignerOptions,
    capabilities: readonly BpmnFeature[],
): BpmnFeature[] {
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
        lintFeature(options),
        outsideChangeMarks(),
        peerPresence(),
        ...capabilities,
        // Registered even with a bridge: the bridge module expects to disable it.
        nativeCopyPaste(),
        ...(options.clipboard ? [clipboard(options.clipboard)] : []),
        callerFeature(options),
    ];
}

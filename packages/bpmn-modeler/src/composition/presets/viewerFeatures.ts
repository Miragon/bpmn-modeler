import type { BpmnFeature } from "../../kernel/domain/bpmnFeature";
import { minimap } from "../../minimap/adapter/in/minimapFeature";
import { readonlyModelNavigation } from "../../modelNavigation/adapter/in/readonlyModelNavigationFeature";
import { outline } from "../../outline/adapter/in/outlineFeature";
import { neutralPanel } from "../../propertiesPanel/adapter/in/neutralPanelFeature";
import { propertiesPanel } from "../../propertiesPanel/adapter/in/propertiesPanelFeature";
import { readonlyTokenSimulation } from "../../tokenSimulation/adapter/in/readonlyTokenSimulationFeature";
import type { ViewerOptions } from "../../viewer/port/publicApi";
import { callerFeature } from "./callerFeature";

/** The viewer's features in today's module order; the caller's come last, so they win. */
export function viewerFeatures(container: HTMLElement, options: ViewerOptions): BpmnFeature[] {
    const panel = options.propertiesPanel;
    const navigation = options.capabilities?.modelNavigation;
    return [
        outline(),
        minimap({ open: false }),
        readonlyTokenSimulation(),
        ...(panel
            ? [
                  neutralPanel(),
                  propertiesPanel({ parent: panel.parent, feelPopupContainer: container }),
              ]
            : []),
        ...(navigation ? [readonlyModelNavigation(navigation)] : []),
        callerFeature(options),
    ];
}

import type { BpmnFeature } from "../../kernel/domain/bpmnFeature";
import { minimap } from "../../minimap/adapter/in/minimapFeature";
import { outline } from "../../outline/adapter/in/outlineFeature";
import { peerPresence } from "../../peerPresence/adapter/in/peerPresenceFeature";
import { neutralPanel } from "../../propertiesPanel/adapter/in/neutralPanelFeature";
import { propertiesPanel } from "../../propertiesPanel/adapter/in/propertiesPanelFeature";
import { readonlyTokenSimulation } from "../../tokenSimulation/adapter/in/readonlyTokenSimulationFeature";
import type { ViewerOptions } from "../../viewer/port/publicApi";
import { callerFeature } from "./callerFeature";

/**
 * The viewer's features in today's module order, with `capabilities` (`viewerCapabilities`)
 * before the caller's, which come last, so they win.
 */
export function viewerFeatures(
    container: HTMLElement,
    options: ViewerOptions,
    capabilities: readonly BpmnFeature[],
): BpmnFeature[] {
    const panel = options.propertiesPanel;
    return [
        outline(),
        minimap({ open: false }),
        readonlyTokenSimulation(),
        peerPresence(),
        ...(panel
            ? [
                  neutralPanel(),
                  propertiesPanel({ parent: panel.parent, feelPopupContainer: container }),
              ]
            : []),
        ...capabilities,
        callerFeature(options),
    ];
}

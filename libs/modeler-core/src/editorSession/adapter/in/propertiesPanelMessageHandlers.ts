import { Command, SetPropertiesPanelStateCommand } from "@miragon/bpmn-modeler-shared";

import { PropertiesPanelService } from "../../service/PropertiesPanelService";
import { MessageHandler } from "../../service/WebviewMessageRouter";

/** `GetPropertiesPanelStateCommand` → send the persisted panel visibility. */
export function getPropertiesPanelStateHandler(panelSvc: PropertiesPanelService): MessageHandler {
    return (_message: Command, editorId: string) => {
        panelSvc.sendPropertiesPanelState(editorId);
    };
}

/** `SetPropertiesPanelStateCommand` → persist the panel visibility. */
export function setPropertiesPanelStateHandler(
    panelSvc: PropertiesPanelService,
): MessageHandler<SetPropertiesPanelStateCommand> {
    return (message) => {
        panelSvc.setPropertiesPanelVisibility(message.visible);
    };
}

import {
    Command,
    type MessageOfType,
    SetPropertiesPanelStateCommand,
} from "@miragon/bpmn-modeler-shared";

import { PropertiesPanelService } from "../../service/PropertiesPanelService";
import { CommandTable, MessageHandler } from "../../service/WebviewMessageRouter";

type PropertiesPanelCommand = MessageOfType<
    "GetPropertiesPanelStateCommand" | "SetPropertiesPanelStateCommand"
>;

/** `GetPropertiesPanelStateCommand` → send the persisted panel visibility. */
export function getPropertiesPanelStateHandler(panelSvc: PropertiesPanelService): MessageHandler {
    return (_message: Command, editorId: string) => {
        void panelSvc.sendPropertiesPanelState(editorId);
    };
}

/** `SetPropertiesPanelStateCommand` → persist the panel visibility. */
export function setPropertiesPanelStateHandler(
    panelSvc: PropertiesPanelService,
): MessageHandler<SetPropertiesPanelStateCommand> {
    return (message) => {
        void panelSvc.setPropertiesPanelVisibility(message.visible);
    };
}

/** Every modeler editor's panel commands: a host that keeps no panel choice still answers the state. */
export function propertiesPanelRoutes(
    panelSvc: PropertiesPanelService,
): CommandTable<PropertiesPanelCommand> {
    return {
        GetPropertiesPanelStateCommand: [getPropertiesPanelStateHandler(panelSvc)],
        SetPropertiesPanelStateCommand: panelSvc.keepsVisibility
            ? [setPropertiesPanelStateHandler(panelSvc)]
            : { ignored: "the host does not keep the panel visibility" },
    };
}

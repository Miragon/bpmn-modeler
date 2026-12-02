import type { MessageOfType, ProtocolCommandType } from "../../protocol/domain/protocolMessageMap";

/** Every command the add-ons view may post to its host. */
export const ADD_ONS_VIEW_COMMAND_TYPES = [
    "LogInfoCommand",
    "LogErrorCommand",
    "GetAddOnCatalogCommand",
    "AddOnRequestCommand",
    "OpenAddOnDetailCommand",
    "GetAddOnAboutCommand",
] as const satisfies readonly ProtocolCommandType[];

export type AddOnsViewCommandType = (typeof ADD_ONS_VIEW_COMMAND_TYPES)[number];

export type AddOnsViewCommand = MessageOfType<AddOnsViewCommandType>;

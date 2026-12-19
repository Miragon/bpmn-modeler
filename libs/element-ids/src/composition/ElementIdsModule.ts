import { ElementIdCommands } from "../adapter/in/ElementIdCommands";
import { FollowNameBehavior } from "../adapter/in/FollowNameBehavior";
import { IdFromNamePropertiesProvider } from "../adapter/in/IdFromNamePropertiesProvider";
import { ElementIdsService } from "../service/ElementIdsService";

export const ElementIdsModule = {
    __init__: ["elementIdCommands", "followNameBehavior", "idFromNamePropertiesProvider"],
    elementIdCommands: ["type", ElementIdCommands],
    elementIds: ["type", ElementIdsService],
    followNameBehavior: ["type", FollowNameBehavior],
    idFromNamePropertiesProvider: ["type", IdFromNamePropertiesProvider],
};

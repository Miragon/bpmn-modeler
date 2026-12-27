import {
    EditorPointerMovedCommand,
    EditorSelectionChangedCommand,
    GetBpmnFileCommand,
} from "@miragon/bpmn-modeler-shared";

import { MessageHandler } from "../../../editorSession/service/WebviewMessageRouter";
import { LiveRoomPresence } from "../../service/LiveRoomPresence";
import { LocalAgentPresence } from "../../service/LocalAgentPresence";

/** `GetBpmnFileCommand` → tell the page, which booted, who works on the document. */
export function peersOfBootedPageHandler(
    localAgents: Pick<LocalAgentPresence, "pageAsked">,
    liveRooms: Pick<LiveRoomPresence, "pageAsked">,
): MessageHandler<GetBpmnFileCommand> {
    return (_message, editorId) => {
        localAgents.pageAsked(editorId);
        liveRooms.pageAsked(editorId);
    };
}

/** `EditorSelectionChangedCommand` → show the others in the document's room what the user selects. */
export function editorSelectionChangedHandler(
    liveRooms: Pick<LiveRoomPresence, "selectionChanged">,
): MessageHandler<EditorSelectionChangedCommand> {
    return ({ selection }, editorId) => liveRooms.selectionChanged(editorId, selection);
}

/** `EditorPointerMovedCommand` → show the others in the document's room where the user points. */
export function editorPointerMovedHandler(
    liveRooms: Pick<LiveRoomPresence, "pointerMoved">,
): MessageHandler<EditorPointerMovedCommand> {
    return ({ pointer }, editorId) => liveRooms.pointerMoved(editorId, pointer);
}

import { GetBpmnFileCommand } from "@miragon/bpmn-modeler-shared";

import { MessageHandler } from "../../../editorSession/service/WebviewMessageRouter";
import { LocalAgentPresence } from "../../service/LocalAgentPresence";

/** `GetBpmnFileCommand` → tell the page, which booted, who works on the document. */
export function peersOfBootedPageHandler(
    presence: Pick<LocalAgentPresence, "pageAsked">,
): MessageHandler<GetBpmnFileCommand> {
    return (_message, editorId) => presence.pageAsked(editorId);
}

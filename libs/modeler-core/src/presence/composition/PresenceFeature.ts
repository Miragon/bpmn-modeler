import { GetBpmnFileCommand } from "@miragon/bpmn-modeler-shared";

import { EditorContribution } from "../../editorSession/service/EditorContribution";
import { EditorSessionStore } from "../../editorSession/service/EditorSessionStore";
import { LoggerPort } from "../../kernel/port/hostPorts";
import { peersOfBootedPageHandler } from "../adapter/in/presenceMessageHandlers";
import { AgentRecordSource } from "../port/AgentRecordSource";
import { LocalAgentPresence } from "../service/LocalAgentPresence";

export interface PresenceHostPorts {
    readonly store: EditorSessionStore;
    readonly notifier: LoggerPort;
    readonly agentRecords: AgentRecordSource;
}

/** Shows the BPMN editor which agents work on its file through designIQ local. */
export class PresenceFeature {
    readonly editorContribution: EditorContribution<GetBpmnFileCommand>;

    private readonly localAgents: LocalAgentPresence;

    constructor(ports: PresenceHostPorts) {
        this.localAgents = new LocalAgentPresence(ports.store, ports.agentRecords, ports.notifier);
        this.editorContribution = {
            commandHandlers: { GetBpmnFileCommand: peersOfBootedPageHandler(this.localAgents) },
            participant: this.localAgents,
        };
    }

    dispose(): void {
        this.localAgents.dispose();
    }
}

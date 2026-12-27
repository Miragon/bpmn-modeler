import {
    EditorPointerMovedCommand,
    EditorSelectionChangedCommand,
    GetBpmnFileCommand,
} from "@miragon/bpmn-modeler-shared";

import { EditorContribution } from "../../editorSession/service/EditorContribution";
import { EditorSessionStore } from "../../editorSession/service/EditorSessionStore";
import { LoggerPort } from "../../kernel/port/hostPorts";
import {
    editorPointerMovedHandler,
    editorSelectionChangedHandler,
    peersOfBootedPageHandler,
} from "../adapter/in/presenceMessageHandlers";
import { AgentRecordSource } from "../port/AgentRecordSource";
import { RoomPresenceSource } from "../port/RoomPresenceSource";
import { LiveRoomPresence } from "../service/LiveRoomPresence";
import { LocalAgentPresence } from "../service/LocalAgentPresence";

export interface PresenceHostPorts {
    readonly store: EditorSessionStore;
    readonly notifier: LoggerPort;
    readonly agentRecords: AgentRecordSource;
    readonly rooms: RoomPresenceSource;
}

/**
 * Shows the BPMN editor who else works on its document, and them what its user
 * selects and points at. The document's uri decides the one source: a file has
 * the agents of designIQ local, a designIQ document its live room.
 */
export class PresenceFeature {
    readonly editorContribution: EditorContribution<
        GetBpmnFileCommand | EditorSelectionChangedCommand | EditorPointerMovedCommand
    >;

    private readonly localAgents: LocalAgentPresence;
    private readonly liveRooms: LiveRoomPresence;

    constructor({ store, notifier, agentRecords, rooms }: PresenceHostPorts) {
        const localAgents = (this.localAgents = new LocalAgentPresence(
            store,
            agentRecords,
            notifier,
        ));
        const liveRooms = (this.liveRooms = new LiveRoomPresence(store, rooms, notifier));
        this.editorContribution = {
            commandHandlers: {
                GetBpmnFileCommand: peersOfBootedPageHandler(localAgents, liveRooms),
                EditorSelectionChangedCommand: editorSelectionChangedHandler(liveRooms),
                EditorPointerMovedCommand: editorPointerMovedHandler(liveRooms),
            },
            participant: {
                onResolve: (session) => {
                    localAgents.onResolve(session);
                    liveRooms.onResolve(session);
                },
            },
        };
    }

    dispose(): void {
        this.localAgents.dispose();
        this.liveRooms.dispose();
    }
}

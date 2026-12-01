import { DmnEditorCommand } from "@miragon/bpmn-modeler-shared";

import { NotifierPort, SettingsPort } from "../../../kernel/port/hostPorts";
import { DocumentRendering } from "../../../editorSession/domain/documentRendering";
import { EditorSessionParticipant } from "../../../editorSession/domain/EditorSessionParticipant";
import {
    displayDocumentHandler,
    syncDocumentHandler,
} from "../../../editorSession/adapter/in/documentMessageHandlers";
import {
    getPropertiesPanelStateHandler,
    setPropertiesPanelStateHandler,
} from "../../../editorSession/adapter/in/propertiesPanelMessageHandlers";
import { requestFocusHandler } from "../../../editorSession/adapter/in/webviewFocusMessageHandlers";
import { webviewLogHandler } from "../../../editorSession/adapter/in/webviewLogMessageHandlers";
import { PropertiesPanelStatePort } from "../../../editorSession/port/PropertiesPanelStatePort";
import { documentFlushedHandler } from "../../../editorSession/service/DocumentFlushService";
import { renderParticipantFor } from "../../../editorSession/service/DocumentRenderParticipant";
import { EditorSessionDocuments } from "../../../editorSession/service/EditorSessionDocuments";
import { EditorSessionStore } from "../../../editorSession/service/EditorSessionStore";
import { ModelerDocumentSync } from "../../../editorSession/service/ModelerDocumentSync";
import {
    PANEL_ALWAYS_VISIBLE,
    PropertiesPanelService,
} from "../../../editorSession/service/PropertiesPanelService";
import { logSourceOf } from "../../../editorSession/service/webviewLog";
import {
    CommandTable,
    WebviewMessageRouter,
} from "../../../editorSession/service/WebviewMessageRouter";
import { getDmnModelerSettingHandler } from "../adapter/in/dmnMessageHandlers";
import { DmnModelerService } from "../service/DmnModelerService";
import { DmnSettingsBroadcaster } from "../service/DmnSettingsBroadcaster";
import { DmnSettingsParticipant } from "../service/DmnSettingsParticipant";

export interface DmnEditorHostPorts {
    readonly store: EditorSessionStore;
    readonly documents: EditorSessionDocuments;
    readonly settings: SettingsPort;
    readonly notifier: NotifierPort;
}

/** What differs between hosts; an absent capability ignores its command with one reason. */
export interface DmnEditorHostExtensions {
    readonly rendering: DocumentRendering;
    readonly documentSync: ModelerDocumentSync;
    /** Absent: every panel opens visible, and a toggle lasts as long as its webview. */
    readonly propertiesPanelState?: PropertiesPanelStatePort;
}

/**
 * The DMN editor for every host: builds its services from the host's ports,
 * one router from a table that names every DMN editor command, and the session
 * participants in one order. A host runs the router and the participants
 * through its {@link EditorSessionLifecycle}.
 */
export class DmnEditorFeature {
    readonly dmnService: DmnModelerService;
    readonly router: WebviewMessageRouter;
    readonly participants: readonly EditorSessionParticipant[];

    private readonly panel: PropertiesPanelService;

    constructor(ports: DmnEditorHostPorts, extensions: DmnEditorHostExtensions) {
        this.dmnService = new DmnModelerService(ports.store, ports.documents, ports.notifier);
        const settingsBroadcaster = new DmnSettingsBroadcaster(
            ports.store,
            ports.settings,
            ports.notifier,
        );
        this.panel = new PropertiesPanelService(
            ports.store,
            extensions.propertiesPanelState ?? PANEL_ALWAYS_VISIBLE,
            ports.notifier,
        );
        const logToHost = webviewLogHandler(ports.notifier, logSourceOf(ports.documents));
        extensions.documentSync.pendingEdits.serve(".dmn", this.dmnService);

        const commands: CommandTable<DmnEditorCommand> = {
            GetDmnFileCommand: [
                displayDocumentHandler(this.dmnService, ports.notifier, "Dmn modeler is ready"),
            ],
            SyncDocumentCommand: [syncDocumentHandler(this.dmnService)],
            DocumentFlushedCommand: [documentFlushedHandler(extensions.documentSync.flushes)],
            LogWarningCommand: [logToHost],
            LogErrorCommand: [logToHost],
            RequestFocusCommand: [requestFocusHandler(ports.store)],
            GetDmnModelerSettingCommand: [getDmnModelerSettingHandler(settingsBroadcaster)],
            GetPropertiesPanelStateCommand: [getPropertiesPanelStateHandler(this.panel)],
            SetPropertiesPanelStateCommand: extensions.propertiesPanelState
                ? [setPropertiesPanelStateHandler(this.panel)]
                : { ignored: "the host does not keep the panel visibility" },
        };
        this.router = WebviewMessageRouter.fromTable(commands);

        this.participants = [
            renderParticipantFor(extensions.rendering, this.dmnService, ".dmn", ports.notifier),
            new DmnSettingsParticipant(settingsBroadcaster),
        ];
    }

    initialPanelVisible(): boolean {
        return this.panel.getPersistedPanelVisibility();
    }
}

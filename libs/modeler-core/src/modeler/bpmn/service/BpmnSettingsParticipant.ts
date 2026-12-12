import {
    EditorSessionContext,
    EditorSessionParticipant,
} from "../../../editorSession/domain/EditorSessionParticipant";
import { BpmnSettingsBroadcaster } from "./BpmnSettingsBroadcaster";

/**
 * Wires the BPMN settings broadcast for a session, so modeler/language settings
 * are pushed to the webview and kept in sync on change; a page kept hidden gets
 * the newest language once shown.
 */
export class BpmnSettingsParticipant implements EditorSessionParticipant {
    constructor(private readonly settingsBroadcaster: BpmnSettingsBroadcaster) {}

    onResolve(session: EditorSessionContext): void {
        this.settingsBroadcaster.subscribe(session.editorId);
        session.onOwedRenderDue("language", () =>
            this.settingsBroadcaster.setLanguage(session.editorId),
        );
    }
}

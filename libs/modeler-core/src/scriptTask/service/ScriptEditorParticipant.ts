import {
    EditorSessionContext,
    EditorSessionParticipant,
} from "../../editorSession/domain/EditorSessionParticipant";
import { ScriptVariableStore } from "../domain/ScriptVariableStore";
import { ScriptTabService } from "./ScriptTabService";

/**
 * A closed editor takes its script tabs, its script files and its process
 * variables with it, so a reopened editor never completes stale variables.
 * A page kept hidden gets the script edits held from it once it is shown and
 * given its document. Opening and syncing scripts are message-driven.
 */
export class ScriptEditorParticipant implements EditorSessionParticipant {
    constructor(
        private readonly scriptTabs: ScriptTabService,
        private readonly variables: ScriptVariableStore,
    ) {}

    onResolve(session: EditorSessionContext): void {
        session.onOwedPostDue(
            "scriptEdits",
            () => void this.scriptTabs.replayHeldEdits(session.editorId),
        );
        session.onDispose(() => {
            this.scriptTabs.disposeEditor(session.editorId);
            this.variables.clear(session.editorId);
        });
    }
}

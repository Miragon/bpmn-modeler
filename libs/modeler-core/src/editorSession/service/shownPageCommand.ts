import { NotifierPort } from "../../kernel/port/hostPorts";
import { FOCUS_BPMN_DIAGRAM_MESSAGE } from "../domain/CommandTarget";
import { EditorSessionStore } from "./EditorSessionStore";

const COMMAND_FAILED_MESSAGE = "The modeler could not run the command.";

/**
 * Runs a command that reads or changes the target's page, or answers it with
 * `hint` when {@link EditorSessionStore.reachCommandTarget} refuses it. The
 * action starts in the same tick, before the target can move; its failure is
 * reported as an error.
 */
export async function runOnShownPage(
    store: Pick<EditorSessionStore, "reachCommandTarget">,
    notifier: Pick<NotifierPort, "notifyError" | "showInfo">,
    action: (editorId: string) => Promise<void>,
    hint: string = FOCUS_BPMN_DIAGRAM_MESSAGE,
): Promise<void> {
    const reach = store.reachCommandTarget();
    if (reach.kind === "refuse") {
        notifier.showInfo(hint);
        return;
    }
    try {
        await action(reach.editorId);
    } catch (error) {
        // The page was shown, so the focus hint would send the user to the wrong fix.
        notifier.notifyError(
            COMMAND_FAILED_MESSAGE,
            error instanceof Error ? error : new Error(String(error)),
        );
    }
}

import { NotifierPort } from "../../kernel/port/hostPorts";
import { FOCUS_BPMN_DIAGRAM_MESSAGE } from "../domain/CommandTarget";
import { EditorSessionStore } from "./EditorSessionStore";

/**
 * Runs a command that reads or changes the target's page, or answers it with
 * `hint` when {@link EditorSessionStore.reachCommandTarget} refuses it. The
 * action starts in the same tick, before the target can move.
 */
export async function runOnShownPage(
    store: Pick<EditorSessionStore, "reachCommandTarget">,
    notifier: Pick<NotifierPort, "logError" | "showInfo">,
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
        notifier.logError(error instanceof Error ? error : new Error(String(error)));
        notifier.showInfo(hint);
    }
}

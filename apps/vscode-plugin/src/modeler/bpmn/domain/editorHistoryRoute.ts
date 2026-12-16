import type { EditorHistoryStep } from "@miragon/bpmn-modeler-shared";

/** VS Code's own undo and redo, still reachable while the extension holds `undo` and `redo`. */
export const DOCUMENT_HISTORY_COMMANDS: Record<EditorHistoryStep, string> = {
    undo: "default:undo",
    redo: "default:redo",
};

export type EditorHistoryRoute =
    { kind: "diagram"; editorId: string } | { kind: "document"; command: string };

/**
 * `diagram` is the BPMN editor the step would run in, `resource` the resource
 * a menu names for it, as a code editor's context menu names its model.
 */
export function editorHistoryRoute(
    step: EditorHistoryStep,
    diagram: string | undefined,
    resource: string | undefined,
): EditorHistoryRoute {
    if (diagram === undefined || (resource !== undefined && resource !== diagram)) {
        return { kind: "document", command: DOCUMENT_HISTORY_COMMANDS[step] };
    }
    return { kind: "diagram", editorId: diagram };
}

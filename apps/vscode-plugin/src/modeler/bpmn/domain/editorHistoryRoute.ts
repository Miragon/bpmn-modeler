import type { EditorHistoryStep } from "@miragon/bpmn-modeler-shared";

export type EditorHistoryRoute =
    | { kind: "diagram"; editorId: string }
    | { kind: "document"; command: string };

export function editorHistoryRoute(
    step: EditorHistoryStep,
    diagram: string | undefined,
    resource: string | undefined,
): EditorHistoryRoute {
    void resource;
    return diagram === undefined
        ? { kind: "document", command: step }
        : { kind: "diagram", editorId: diagram };
}

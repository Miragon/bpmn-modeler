import { commands, ExtensionContext, TabInputCustom, window } from "vscode";

import { BPMN_VIEW_TYPE, EditorSessionStore, NotifierPort } from "@miragon/bpmn-modeler-core";
import {
    EDITOR_HISTORY_STEPS,
    type EditorHistoryStep,
    EditorHistoryStepQuery,
} from "@miragon/bpmn-modeler-shared";

import { BPMN_DIAGRAM_ACTIVE_WHEN } from "./CommandController";

export const UNDO_IN_DIAGRAM_CMD = "bpmn-modeler.undoInDiagram";
export const REDO_IN_DIAGRAM_CMD = "bpmn-modeler.redoInDiagram";

const ACTIVE_TAB_OUTSIDE_TEXT = `${BPMN_DIAGRAM_ACTIVE_WHEN} && !inputFocus && !terminalFocus`;

/**
 * Wherever the focus is while a BPMN tab is active, as VS Code's undo of the document reads no focus,
 * except a surface with its own undo: a text input (the terminal's too) and the Explorer's file operations,
 * which `explorer.enableUndo` can switch off.
 */
export const DIAGRAM_HISTORY_KEY_WHEN = `${ACTIVE_TAB_OUTSIDE_TEXT} && !filesExplorerFocus || ${ACTIVE_TAB_OUTSIDE_TEXT} && !config.explorer.enableUndo`;

const STEP_COMMANDS: Record<EditorHistoryStep, string> = {
    undo: UNDO_IN_DIAGRAM_CMD,
    redo: REDO_IN_DIAGRAM_CMD,
};

/**
 * Runs Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y, and the palette's Undo and Redo in
 * Diagram, on the BPMN editor's own history instead of VS Code's undo of the
 * shared document, which takes back a co-writer's change too. A pane without
 * an editor session, as a diff or merge pane, keeps VS Code's undo.
 */
export class EditorHistoryController {
    constructor(
        private readonly editorStore: Pick<
            EditorSessionStore,
            "getFocusedEditorId" | "hasEditor" | "postMessage"
        >,
        private readonly notifier: Pick<NotifierPort, "logError">,
    ) {}

    register(context: ExtensionContext): void {
        context.subscriptions.push(
            ...EDITOR_HISTORY_STEPS.map((step) =>
                commands.registerCommand(STEP_COMMANDS[step], () => this.takeStep(step)),
            ),
        );
    }

    private async takeStep(step: EditorHistoryStep): Promise<void> {
        const editorId = this.focusedDiagram() ?? this.diagramInActiveTab();
        if (editorId === undefined) {
            await commands.executeCommand(step);
            return;
        }
        try {
            await this.editorStore.postMessage(editorId, new EditorHistoryStepQuery(step));
        } catch (error) {
            this.notifier.logError(error instanceof Error ? error : new Error(String(error)));
        }
    }

    // The store holds the DMN and Form editors' sessions too.
    private focusedDiagram(): string | undefined {
        const editorId = this.editorStore.getFocusedEditorId();
        if (editorId === undefined) return undefined;
        const isDiagram = window.tabGroups.all.some((group) =>
            group.tabs.some((tab) => diagramIdOf(tab.input) === editorId),
        );
        return isDiagram ? editorId : undefined;
    }

    // The Command Palette can leave the diagram's panel inactive while its tab stays the active one.
    private diagramInActiveTab(): string | undefined {
        const editorId = diagramIdOf(window.tabGroups.activeTabGroup.activeTab?.input);
        return editorId !== undefined && this.editorStore.hasEditor(editorId)
            ? editorId
            : undefined;
    }
}

function diagramIdOf(input: unknown): string | undefined {
    return input instanceof TabInputCustom && input.viewType === BPMN_VIEW_TYPE
        ? input.uri.toString()
        : undefined;
}

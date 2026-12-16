import type { Widget } from "@theia/core/lib/browser";
import { ApplicationShell } from "@theia/core/lib/browser/shell/application-shell";
import type { UndoRedoHandler } from "@theia/core/lib/browser/undo-redo-handler";
import { CommandService } from "@theia/core/lib/common/command";
import { inject, injectable } from "@theia/core/shared/inversify";
import {
    hasOwnUndoHistory,
    REDO_IN_DIAGRAM_COMMAND,
    UNDO_IN_DIAGRAM_COMMAND,
} from "../../domain/modeler-editor-ids";

interface CustomEditorWidget extends Widget {
    viewType?: string;
}

/**
 * Edit > Undo and Redo run `core.undo` and `core.redo`, which Theia's
 * custom-editor handler would take as an undo of the shared document, whoever
 * changed it last. The BPMN editor's tab runs the diagram's own history, as
 * Ctrl+Z does; a focused text input (1000) keeps its own.
 */
@injectable()
export class BpmnUndoRedoHandler implements UndoRedoHandler<Widget> {
    readonly priority = 500;

    @inject(ApplicationShell)
    protected readonly shell!: ApplicationShell;

    @inject(CommandService)
    protected readonly commands!: CommandService;

    select(): Widget | undefined {
        const current = this.shell.currentWidget as CustomEditorWidget | undefined;
        return hasOwnUndoHistory(current?.viewType) ? current : undefined;
    }

    undo(): void {
        void this.commands.executeCommand(UNDO_IN_DIAGRAM_COMMAND);
    }

    redo(): void {
        void this.commands.executeCommand(REDO_IN_DIAGRAM_COMMAND);
    }
}

import { RENAME_ELEMENT_IDS_COMMAND, UPDATE_LABEL_ID_COMMAND } from "../../domain/commandNames";
import { RenameElementIdsHandler, UpdateLabelIdHandler } from "./RenameElementIdsHandler";

interface EventBusLike {
    on(event: string, listener: () => void): void;
}

interface InjectorLike {
    get<T>(name: string, strict: false): T | null;
}

interface CommandStackLike {
    registerHandler(command: string, handler: unknown): void;
}

/** Registers the rename commands once the diagram is up; inert on a surface without a command stack. */
export function ElementIdCommands(eventBus: EventBusLike, injector: InjectorLike): void {
    const commandStack = injector.get<CommandStackLike>("commandStack", false);
    if (!commandStack) return;

    eventBus.on("diagram.init", () => {
        commandStack.registerHandler(RENAME_ELEMENT_IDS_COMMAND, RenameElementIdsHandler);
        commandStack.registerHandler(UPDATE_LABEL_ID_COMMAND, UpdateLabelIdHandler);
    });
}

(ElementIdCommands as unknown as { $inject: string[] }).$inject = ["eventBus", "injector"];

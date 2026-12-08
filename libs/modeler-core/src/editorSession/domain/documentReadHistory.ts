import { isBlankDocument } from "@miragon/bpmn-modeler-types/domain";

/**
 * What an editor session has seen its document hold. A blank document is a new
 * file only until the session has seen a model in it; after that, blank means
 * someone emptied the model, and initialising it would overwrite their change.
 */
export class DocumentReadHistory {
    private heldModel = false;

    recordContent(content: string): void {
        if (!isBlankDocument(content)) this.heldModel = true;
    }

    recordInitialization(_content: string): void {}

    blankIsNewFile(): boolean {
        return !this.heldModel;
    }
}

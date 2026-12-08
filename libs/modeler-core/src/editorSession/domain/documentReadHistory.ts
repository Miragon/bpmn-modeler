import { isBlankDocument } from "@miragon/bpmn-modeler-types/domain";

/**
 * What an editor session has seen its document hold. A blank document is a new
 * file until the session has seen a model other than its own initialisation;
 * after that, blank means someone emptied the model, and initialising it would
 * overwrite their change. Undoing the initialisation leaves a new file again.
 */
export class DocumentReadHistory {
    private initialization: string | undefined;
    private firstModel: string | undefined;
    private heldTwoModels = false;

    recordContent(content: string): void {
        if (isBlankDocument(content) || content === this.initialization) return;
        if (this.firstModel === undefined) this.firstModel = content;
        else if (content !== this.firstModel) this.heldTwoModels = true;
    }

    /**
     * A host can read the initialisation back before its write confirms, so a
     * model seen before this call may still turn out to be the session's own.
     */
    recordInitialization(content: string): void {
        this.initialization = content;
        if (this.firstModel === content) this.firstModel = undefined;
    }

    blankIsNewFile(): boolean {
        return this.firstModel === undefined && !this.heldTwoModels;
    }
}

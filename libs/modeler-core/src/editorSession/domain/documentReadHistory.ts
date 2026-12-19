import { isBlankDocument, normalizeLineEndings } from "@miragon/bpmn-modeler-types/domain";

/**
 * What an editor session has seen its document hold, line endings aside: a
 * host reads the initialisation back in its own. A blank document is a new
 * file until the session has seen a model other than its own initialisation;
 * after that, blank means someone emptied the model, and initialising it would
 * overwrite their change. Undoing the initialisation leaves a new file again.
 */
export class DocumentReadHistory {
    private initialization: string | undefined;
    private firstModel: string | undefined;
    private heldTwoModels = false;

    recordContent(content: string): void {
        if (isBlankDocument(content)) return;
        const model = normalizeLineEndings(content);
        if (model === this.initialization) return;
        if (this.firstModel === undefined) this.firstModel = model;
        else if (model !== this.firstModel) this.heldTwoModels = true;
    }

    /**
     * A host can read the initialisation back before its write confirms, so a
     * model seen before this call may still turn out to be the session's own.
     */
    recordInitialization(content: string): void {
        this.initialization = normalizeLineEndings(content);
        if (this.firstModel === this.initialization) this.firstModel = undefined;
    }

    /** Whether `content` is a new file to initialise. */
    isNewFile(content: string): boolean {
        return isBlankDocument(content) && this.firstModel === undefined && !this.heldTwoModels;
    }
}

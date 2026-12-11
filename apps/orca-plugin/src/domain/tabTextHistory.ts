import { isBlankDocument } from "@miragon/bpmn-modeler-types/domain";

/** What a tab does with a blank text from Orca. */
export type BlankTextOpening = "newModel" | "keepNewModel" | "emptiedDocument";

/**
 * What an Orca tab has been handed and shown, as far as it decides what a
 * blank text means. Orca has no engine picker and writes nothing of its own,
 * so a blank text is a new file until the tab has seen content: any text,
 * readable or not, or the user's edit of the new model. After that, blank
 * means someone emptied the document, mostly a peer replacing the text in two
 * steps, and the tab turns read-only so an edit in between writes no model
 * into it. A read-only tab starts no model.
 */
export class TabTextHistory {
    private sawContent = false;
    private showsNewModel = false;

    constructor(private readonly editable: boolean) {}

    /** Before the import: a text the tab cannot read still held content. */
    textReceived(text: string): void {
        if (!isBlankDocument(text)) this.sawContent = true;
    }

    edited(): void {
        this.sawContent = true;
    }

    newModelShown(): void {
        this.showsNewModel = true;
    }

    blankTextOpens(): BlankTextOpening {
        if (!this.editable || this.sawContent) return "emptiedDocument";
        return this.showsNewModel ? "keepNewModel" : "newModel";
    }
}

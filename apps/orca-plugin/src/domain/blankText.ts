/** What a tab does with a blank text from Orca. */
export type BlankTextOpening = "newModel" | "keepNewModel" | "emptiedDocument";

/**
 * Orca has no engine picker and writes nothing of its own, so a blank text is
 * a new file until the tab has held a model: an imported one, or the user's
 * edit of the new model. After that, blank means someone emptied the document,
 * mostly a peer replacing the text in two steps, and the tab turns read-only
 * so an edit in between writes no model into it. A read-only tab starts no
 * model.
 */
export function blankTextOpens(tab: {
    readonly editable: boolean;
    readonly heldModel: boolean;
    readonly showsNewModel: boolean;
}): BlankTextOpening {
    if (!tab.editable || tab.heldModel) return "emptiedDocument";
    return tab.showsNewModel ? "keepNewModel" : "newModel";
}

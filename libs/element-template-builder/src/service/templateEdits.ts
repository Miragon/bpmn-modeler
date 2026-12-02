import { applyEdits, modify } from "jsonc-parser";

import { insertionIndexFor, textFormatOf, type ApplyTemplateEdits } from "../domain/templateText";

export const applyTemplateEdits: ApplyTemplateEdits = (text, templatePath, edits) => {
    const formattingOptions = textFormatOf(text);
    let current = text;
    for (const edit of edits) {
        const value = edit.kind === "remove" ? undefined : edit.value;
        try {
            const changes = modify(current, [...templatePath, ...edit.path], value, {
                formattingOptions,
                isArrayInsertion: edit.kind === "insert",
                getInsertionIndex: insertionIndexFor(edit.path),
            });
            current = applyEdits(current, changes);
        } catch {
            // jsonc-parser throws when a value on the path is not the container the path needs.
            return { kind: "refused", path: edit.path };
        }
    }
    return { kind: "applied", text: current };
};

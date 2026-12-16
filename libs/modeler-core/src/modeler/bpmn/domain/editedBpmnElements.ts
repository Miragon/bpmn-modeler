import { bpmnElementIdsChangedBetween, type LineAlignment } from "@miragon/bpmn-modeler-shared";
import { decodeXmlEntities } from "@miragon/bpmn-modeler-types/domain";

import { EditedElement } from "../../../editorSession/domain/documentWrite";

function attribute(line: string, name: string): string | undefined {
    return new RegExp(`\\s${name}="([^"]*)"`).exec(line)?.[1];
}

function nameOf(elementId: string, texts: readonly (readonly string[])[]): string | undefined {
    const idAttribute = ` id="${elementId}"`;
    for (const lines of texts) {
        const line = lines.find((candidate) => candidate.includes(idAttribute));
        const name = line && attribute(line, "name");
        if (name !== undefined) return decodeXmlEntities(name);
    }
    return undefined;
}

/**
 * The elements an edit changed from `base` to `edited`, in document order
 * (`bpmnElementIdsChangedBetween`), each named as the user knew it when
 * editing: as `base` names it, else, for an element the edit added, as
 * `edited` does. Nothing past the line diff's bound.
 */
export function bpmnElementsEditedBetween(
    base: string,
    edited: string,
    alignment: LineAlignment = "myers",
): EditedElement[] {
    const edits = bpmnElementIdsChangedBetween(base, edited, alignment) ?? [];
    if (edits.length === 0) return [];
    const texts = [base.split(/\r?\n/), edited.split(/\r?\n/)];
    return edits.map((elementId) => {
        const elementName = nameOf(elementId, texts);
        return elementName === undefined ? { elementId } : { elementId, elementName };
    });
}

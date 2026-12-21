import {
    bpmnElementIdsChangedBetween,
    bpmnElementName,
    withTextReadings,
} from "@miragon/bpmn-modeler-shared";
import { decodeXmlEntities } from "@miragon/bpmn-modeler-types/domain";

import { EditedElement } from "../../../editorSession/domain/documentWrite";

function nameOf(elementId: string, texts: readonly string[]): string | undefined {
    for (const text of texts) {
        const name = bpmnElementName(text, elementId);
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
export function bpmnElementsEditedBetween(base: string, edited: string): EditedElement[] {
    return withTextReadings(() => elementsEditedBetween(base, edited));
}

function elementsEditedBetween(base: string, edited: string): EditedElement[] {
    const edits = bpmnElementIdsChangedBetween(base, edited) ?? [];
    if (edits.length === 0) return [];
    const texts = [base, edited];
    return edits.map((elementId) => {
        const elementName = nameOf(elementId, texts);
        return elementName === undefined ? { elementId } : { elementId, elementName };
    });
}

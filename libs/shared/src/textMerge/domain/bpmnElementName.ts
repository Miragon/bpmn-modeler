import { textReading } from "./textReading";
import { xmlAttribute } from "./xmlTags";

/**
 * The `name` of the element `elementId` names, from the first line as read
 * that carries its id as markup, so a comment that holds a line like it is
 * text; `undefined` where no such line names it.
 */
export function bpmnElementName(text: string, elementId: string): string | undefined {
    const reading = textReading(text);
    for (let line = 0; line < reading.read.length; line++) {
        if (!reading.idsOn(line).includes(elementId)) continue;
        const name = xmlAttribute(reading.read[line], "name");
        if (name !== undefined) return name;
    }
    return undefined;
}

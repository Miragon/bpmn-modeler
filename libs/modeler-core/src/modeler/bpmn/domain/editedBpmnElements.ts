import { lineChanges } from "@miragon/bpmn-modeler-shared";

import { EditedElement } from "../../../editorSession/domain/documentWrite";

type LineShape = "open" | "close" | "whole" | "other";

function shapeOf(line: string): LineShape {
    const text = line.trim();
    if (text.startsWith("</")) return "close";
    if (!text.startsWith("<") || text.startsWith("<?") || text.startsWith("<!")) return "other";
    return text.endsWith("/>") || text.includes("</") ? "whole" : "open";
}

/** The line that opens the element `index` sits in, or -1 at the root. */
function enclosingStart(lines: readonly string[], index: number): number {
    let depth = 0;
    for (let at = index - 1; at >= 0; at--) {
        const shape = shapeOf(lines[at]);
        if (shape === "close") depth++;
        else if (shape === "open") {
            if (depth === 0) return at;
            depth--;
        }
    }
    return -1;
}

function attribute(line: string, name: string): string | undefined {
    return new RegExp(`\\s${name}="([^"]*)"`).exec(line)?.[1];
}

const DEFINITIONS = /^<([\w.-]+:)?definitions[\s>]/;

/**
 * The semantic element a changed line belongs to: a DI node names the element
 * it draws, a child without an id names its owner, the definitions name none.
 */
function elementIdAt(lines: readonly string[], index: number): string | undefined {
    const shape = shapeOf(lines[index]);
    let at = shape === "open" || shape === "whole" ? index : enclosingStart(lines, index);
    while (at >= 0) {
        const line = lines[at];
        if (DEFINITIONS.test(line.trim())) return undefined;
        const id = attribute(line, "bpmnElement") ?? attribute(line, "id");
        if (id !== undefined) return id;
        at = enclosingStart(lines, at);
    }
    return undefined;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function unescapeXml(text: string): string {
    return text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (entity, code: string) => {
        if (code.startsWith("#x") || code.startsWith("#X")) {
            return String.fromCodePoint(parseInt(code.slice(2), 16));
        }
        if (code.startsWith("#")) return String.fromCodePoint(Number(code.slice(1)));
        return ENTITIES[code] ?? entity;
    });
}

function nameOf(elementId: string, texts: readonly (readonly string[])[]): string | undefined {
    const ownId = ` id="${elementId}"`;
    for (const lines of texts) {
        const line = lines.find((candidate) => candidate.includes(ownId));
        const name = line && attribute(line, "name");
        if (name !== undefined) return unescapeXml(name);
    }
    return undefined;
}

/**
 * The elements an edit changed from `base` to `edited`, in document order,
 * each named as the user knew it when editing: as `base` names it, else, for
 * an element the edit added, as `edited` does. It reads one element
 * per line, as our modeler writes a model; a file in another layout may name
 * an owner or none. Nothing past the line diff's bound.
 */
export function bpmnElementsEditedBetween(base: string, edited: string): EditedElement[] {
    const changes = lineChanges(base, edited);
    if (!changes) return [];
    const baseLines = base.split(/\r?\n/);
    const editedLines = edited.split(/\r?\n/);
    const ids: string[] = [];
    let shift = 0;
    for (const { line, removed, added } of changes) {
        const start = line - 1;
        removed.forEach((_line, offset) => ids.push(elementIdAt(baseLines, start + offset) ?? ""));
        added.forEach((_line, offset) =>
            ids.push(elementIdAt(editedLines, start + shift + offset) ?? ""),
        );
        shift += added.length - removed.length;
    }
    return [...new Set(ids.filter((id) => id !== ""))].map((elementId) => {
        const elementName = nameOf(elementId, [baseLines, editedLines]);
        return elementName === undefined ? { elementId } : { elementId, elementName };
    });
}

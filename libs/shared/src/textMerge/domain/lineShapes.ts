import { markupScan } from "./xmlTags";

/** The start tag a line opens with. */
export interface OpeningTag {
    /** The name without its namespace prefix. */
    readonly localName: string;
    /** The text between the name and the closing `>` or `/>`, empty for none. */
    readonly attributes: string;
    readonly selfClosing: boolean;
}

/** What the tags that start on a line do to the nesting. */
export interface LineShape {
    /** The start tags the line opens minus the end tags it closes; a tag counts on the line it starts on. */
    readonly depth: number;
    /** The start tag at the line's first non-blank column, where that is the line's first tag. */
    readonly opening: OpeningTag | undefined;
    /** Whether the line starts inside a tag that an earlier line starts. */
    readonly inTag: boolean;
    /** Whether a tag that starts on the line ends on a later one. */
    readonly tagRunsOn: boolean;
}

interface ShapeBeingRead {
    depth: number;
    opening: OpeningTag | undefined;
    inTag: boolean;
    tagRunsOn: boolean;
    sawTag: boolean;
}

const SLASH = 47;
const NAME_END = /[\s/>]/;

/**
 * Each line's shape (`LineShape`) from the tags the markup scan found
 * (`MarkupScan.tags`, start and end in pairs), so a section's markup is text
 * and a tag over lines counts once, on the line it starts on: one pass over
 * the tags and the lines.
 */
export function lineShapes(
    text: string,
    lines: readonly string[],
    tags: readonly number[],
): LineShape[] {
    const shapes: ShapeBeingRead[] = lines.map(() => ({
        depth: 0,
        opening: undefined,
        inTag: false,
        tagRunsOn: false,
        sawTag: false,
    }));
    let line = 0;
    let lineStart = 0;
    let lineEnd = lines[0].length;
    const advanceTo = (offset: number) => {
        while (offset > lineEnd && line < lines.length - 1) {
            lineStart = lineEnd + 1;
            line++;
            lineEnd = lineStart + lines[line].length;
        }
    };
    for (let at = 0; at < tags.length; at += 2) {
        const [start, end] = [tags[at], tags[at + 1]];
        advanceTo(start);
        const shape = shapes[line];
        const closing = text.charCodeAt(start + 1) === SLASH;
        const selfClosing = !closing && text.charCodeAt(end - 2) === SLASH;
        const runsOn = end - 1 > lineEnd;
        const own = lines[line];
        const first = !shape.sawTag && start - lineStart === own.length - own.trimStart().length;
        shape.sawTag = true;
        if (closing) shape.depth--;
        else if (!selfClosing) shape.depth++;
        if (first && !closing) {
            const nameStart = start + 1;
            const nameLength = text.slice(nameStart, end).search(NAME_END);
            const name = text.slice(nameStart, nameStart + nameLength);
            shape.opening = {
                localName: name.slice(name.lastIndexOf(":") + 1),
                attributes: text.slice(nameStart + nameLength, end - (selfClosing ? 2 : 1)),
                selfClosing,
            };
        }
        if (!runsOn) continue;
        shape.tagRunsOn = true;
        const startLine = line;
        advanceTo(end - 1);
        for (let inside = startLine + 1; inside <= line; inside++) {
            shapes[inside].inTag = true;
            shapes[inside].sawTag = true;
        }
    }
    return shapes;
}

/** The shape of one line read on its own. */
export function lineShape(line: string): LineShape {
    return lineShapes(line, [line], markupScan(line).tags)[0];
}

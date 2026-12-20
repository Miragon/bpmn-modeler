/** The start tag a line opens with. */
export interface OpeningTag {
    /** The name without its namespace prefix. */
    readonly localName: string;
    /** The text between the name and the closing `>` or `/>`, empty for none. */
    readonly attributes: string;
    readonly selfClosing: boolean;
}

/** What the tags that start on a line do to the nesting, read on the line as read. */
export interface LineShape {
    /** The start tags the line opens minus the end tags it closes; a tag counts on the line it starts on. */
    readonly depth: number;
    /** The start tag at the line's first non-blank column, where that is the line's first tag. */
    readonly opening: OpeningTag | undefined;
    /** Whether the line starts inside a tag that an earlier line starts. */
    readonly inTag: boolean;
    /** Whether a tag that starts on the line ends on a later one, or never. */
    readonly tagRunsOn: boolean;
}

interface ShapeBeingRead {
    depth: number;
    opening: OpeningTag | undefined;
    inTag: boolean;
    tagRunsOn: boolean;
    sawTag: boolean;
}

interface PendingTag {
    readonly shape: ShapeBeingRead;
    readonly first: boolean;
    readonly closing: boolean;
    readonly name: string;
    /** The tag's text from just past its name, its lines joined by line breaks. */
    text: string;
}

const NAME = /[\w.:-]+/y;

const LESS_THAN = 60;
const GREATER_THAN = 62;
const SLASH = 47;
const DOUBLE_QUOTE = 34;
const SINGLE_QUOTE = 39;

const RUNS_ON = -1;
const NO_TAG = -2;

/**
 * Where a tag whose name ends at `from` ends, just past its `>`: `RUNS_ON`
 * where the text ends first, `NO_TAG` where a `<` comes first, as XML allows
 * none inside a tag, not even in a quoted value.
 */
function tagEnd(text: string, from: number): number {
    for (let at = from; at < text.length; at++) {
        const code = text.charCodeAt(at);
        if (code === GREATER_THAN) return at + 1;
        if (code === LESS_THAN) return NO_TAG;
        if (code === DOUBLE_QUOTE || code === SINGLE_QUOTE) {
            const close = text.indexOf(text[at], at + 1);
            const less = text.indexOf("<", at + 1);
            if (less >= 0 && (close < 0 || less < close)) return NO_TAG;
            if (close < 0) return RUNS_ON;
            at = close;
        }
    }
    return RUNS_ON;
}

function count(shape: ShapeBeingRead, tag: PendingTag, attributeText: string): void {
    shape.sawTag = true;
    if (tag.closing) {
        shape.depth--;
        return;
    }
    const selfClosing = attributeText.endsWith("/");
    if (!selfClosing) shape.depth++;
    if (tag.first) {
        shape.opening = {
            localName: tag.name.slice(tag.name.lastIndexOf(":") + 1),
            attributes: selfClosing ? attributeText.slice(0, -1) : attributeText,
            selfClosing,
        };
    }
}

/**
 * Each line's shape (`LineShape`), read from the lines as read in one pass,
 * so a section's markup is text and a tag that runs over lines counts once,
 * on the line it starts on.
 */
export function lineShapes(read: readonly string[]): LineShape[] {
    const shapes: ShapeBeingRead[] = [];
    let pending: PendingTag | undefined;
    for (const line of read) {
        const shape: ShapeBeingRead = {
            depth: 0,
            opening: undefined,
            inTag: pending !== undefined,
            tagRunsOn: false,
            sawTag: pending !== undefined,
        };
        shapes.push(shape);
        let from = 0;
        if (pending) {
            // Read on from the tag's start, so a quoted value that runs past a line stays one.
            const whole = `${pending.text}\n${line}`;
            const end = tagEnd(whole, 0);
            if (end === RUNS_ON) {
                pending.text = whole;
                continue;
            }
            if (end >= 0) {
                count(pending.shape, pending, whole.slice(0, end - 1));
                from = end - (whole.length - line.length);
            }
            pending = undefined;
        }
        const indent = line.length - line.trimStart().length;
        for (let at = line.indexOf("<", from); at >= 0;) {
            const closing = line.charCodeAt(at + 1) === SLASH;
            NAME.lastIndex = at + (closing ? 2 : 1);
            const name = NAME.exec(line)?.[0];
            const end = name === undefined ? NO_TAG : tagEnd(line, NAME.lastIndex);
            if (end === NO_TAG) {
                at = line.indexOf("<", at + 1);
                continue;
            }
            const tag: PendingTag = {
                shape,
                first: !shape.sawTag && at === indent,
                closing,
                name: name!,
                text: line.slice(NAME.lastIndex),
            };
            if (end === RUNS_ON) {
                shape.tagRunsOn = true;
                shape.sawTag = true;
                pending = tag;
                break;
            }
            count(shape, tag, line.slice(NAME.lastIndex, end - 1));
            at = line.indexOf("<", end);
        }
    }
    return shapes;
}

/** The shape of one line as read on its own. */
export const lineShape = (line: string): LineShape => lineShapes([line])[0];

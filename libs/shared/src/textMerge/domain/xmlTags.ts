import type { TextRange } from "@miragon/bpmn-modeler-types/domain";

export interface XmlTag {
    /** The name without its namespace prefix. */
    readonly localName: string;
    /** The text between the name and the closing `>` or `/>`, empty for none. */
    readonly attributes: string;
    readonly start: number;
    readonly end: number;
    readonly closing: boolean;
    readonly selfClosing: boolean;
}

export interface MarkupScan {
    /** The comments, CDATA sections, processing instructions and declarations, by their place. */
    readonly sections: TextRange[];
    /** Each tag's start and end, in pairs, in order: the start, end and empty-element tags outside sections, as the parser reads them. */
    readonly tags: number[];
    /**
     * Whether the parser may read the text otherwise than its line readers: a
     * section or a tag that never closes, or a tag `READ_TAG` does not read.
     */
    readonly unreadable: boolean;
}

const BANG = 33;
const QUESTION = 63;
const SLASH = 47;

// Native search: a tag never closed runs to the text's end, which a loop per character makes slow.
const QUOTE_OR_END = /["'>]/g;

/** Where the tag or declaration that starts at `start` ends, just past its `>` outside quotes; -1 for never. */
function tagEnd(text: string, start: number): number {
    QUOTE_OR_END.lastIndex = start + 1;
    for (let match = QUOTE_OR_END.exec(text); match; match = QUOTE_OR_END.exec(text)) {
        const [mark] = match;
        if (mark === ">") return match.index + 1;
        // The parser reads a quote that never closes as a character.
        const close = text.indexOf(mark, match.index + 1);
        if (close >= 0) QUOTE_OR_END.lastIndex = close + 1;
    }
    return -1;
}

/**
 * A start or end tag as the parser reads it: a name it takes, ended by a
 * blank, `/` or `>`, and no `<` inside, also not in a quoted value.
 */
const READ_TAG = /<\/?[A-Za-z_:][\w:.-]*(?:\s(?:[^<>"']|"[^"<]*"|'[^'<]*')*)?\/?>/y;

/**
 * The text's sections and tags, in saxen's top-level scan, which bpmn-moddle
 * parses with: at each `<` outside markup, `<![CDATA[`, `<!--` and `<?` run to
 * the first `]]>`, `-->` or `?>` from that `<` (so `<!-->` and `<?>` close at
 * once), and any other `<` to the first `>` outside quoted values, a
 * declaration (`<!DOCTYPE …>`, an internal subset up to its first such `>`) a
 * section. A tag `READ_TAG` does not read, or a section or tag never closed,
 * makes the text `unreadable`; a section or tag never closed runs to the
 * text's end.
 */
export function markupScan(text: string): MarkupScan {
    const sections: TextRange[] = [];
    const tags: number[] = [];
    let unreadable = false;
    for (let start = text.indexOf("<"); start >= 0;) {
        READ_TAG.lastIndex = start;
        if (READ_TAG.test(text)) {
            tags.push(start, READ_TAG.lastIndex);
            start = text.indexOf("<", READ_TAG.lastIndex);
            continue;
        }
        const second = text.charCodeAt(start + 1);
        let end: number;
        if (second === BANG && text.startsWith("[CDATA[", start + 2))
            end = closedBy(text, start, "]]>");
        else if (second === BANG && text.startsWith("--", start + 2))
            end = closedBy(text, start, "-->");
        else if (second === QUESTION) end = closedBy(text, start, "?>");
        else end = tagEnd(text, start);
        if (end < 0) {
            unreadable = true;
            sections.push([start, text.length]);
            break;
        }
        if (second === BANG || second === QUESTION) {
            sections.push([start, end]);
        } else {
            // The parser reads it as a tag, though one the line readers may read otherwise.
            unreadable = true;
            tags.push(start, end);
        }
        start = text.indexOf("<", end);
    }
    return { sections, tags, unreadable };
}

function closedBy(text: string, start: number, closer: string): number {
    const close = text.indexOf(closer, start);
    return close < 0 ? -1 : close + closer.length;
}

/** The text's sections (`markupScan`). */
export const markupSections = (text: string): TextRange[] => markupScan(text).sections;

const NAME_END = /[\s/>]/g;

/** The tag from `start` to `end` that the scan read (`MarkupScan.tags`). */
export function tagAt(text: string, start: number, end: number): XmlTag {
    const closing = text.charCodeAt(start + 1) === SLASH;
    const nameStart = start + (closing ? 2 : 1);
    NAME_END.lastIndex = nameStart;
    const nameEnd = NAME_END.exec(text)!.index;
    const name = text.slice(nameStart, nameEnd);
    const selfClosing = text.charCodeAt(end - 2) === SLASH;
    return {
        localName: name.slice(name.lastIndexOf(":") + 1),
        attributes: text.slice(nameEnd, end - (selfClosing ? 2 : 1)),
        start,
        end,
        closing,
        selfClosing,
    };
}

/** Each start, end and empty-element tag of `text`, in order, outside its sections (`MarkupScan.tags`). */
export function* xmlTags(text: string): Generator<XmlTag> {
    const { tags } = markupScan(text);
    for (let at = 0; at < tags.length; at += 2) yield tagAt(text, tags[at], tags[at + 1]);
}

const attributePatterns = new Map<string, RegExp>();

/** The value of attribute `name` in a tag or its attribute text, in either quotes. */
export function xmlAttribute(tag: string, name: string): string | undefined {
    let pattern = attributePatterns.get(name);
    if (!pattern) {
        pattern = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`);
        attributePatterns.set(name, pattern);
    }
    const match = pattern.exec(tag);
    return match ? (match[1] ?? match[2]) : undefined;
}

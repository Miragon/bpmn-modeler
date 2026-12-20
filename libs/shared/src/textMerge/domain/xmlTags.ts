import { isInsideRanges, type TextRange } from "@miragon/bpmn-modeler-types/domain";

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

// XML allows no "<" inside a tag, so a tag that never closes is read only up to the next one.
// A name split anywhere or a scan past the next "<" would backtrack polynomially.
const TAG = /<(\/?)([\w.:-]+)(\s(?:"[^"<]*"|'[^'<]*'|[^'"<>])*)?\/?>/g;

export interface MarkupScan {
    /** The comments, CDATA sections, processing instructions and declarations, by their place. */
    readonly sections: TextRange[];
    /** Each tag's start and end, in pairs, in order: where saxen reads a start, end or empty-element tag. */
    readonly tags: number[];
    /**
     * Whether the parser may read the text otherwise than its line readers: a
     * section or a tag that never closes, a `<` inside a tag, a quote in a tag
     * that never closes, or a name the parser does not take.
     */
    readonly unreadable: boolean;
}

const GREATER_THAN = 62;
const BANG = 33;
const QUESTION = 63;
const SLASH = 47;
const DASH = 45;
const DOUBLE_QUOTE = 34;
const SINGLE_QUOTE = 39;

const isNameStart = (code: number) =>
    (code >= 97 && code <= 122) || (code >= 65 && code <= 90) || code === 95 || code === 58;

const isNameChar = (code: number) =>
    isNameStart(code) || (code >= 48 && code <= 57) || code === DASH || code === 46;

const isBlank = (code: number) => code === 32 || (code >= 9 && code <= 13);

/** Whether a tag's text from its `<` holds a name the parser takes, ended by a blank, `/` or `>`. */
function nameIsRead(text: string, start: number): boolean {
    let at = start + (text.charCodeAt(start + 1) === SLASH ? 2 : 1);
    if (!isNameStart(text.charCodeAt(at))) return false;
    while (isNameChar(text.charCodeAt(++at)));
    const after = text.charCodeAt(at);
    return isBlank(after) || after === SLASH || after === GREATER_THAN;
}

/**
 * Where the tag or declaration that starts at `start` ends, just past its
 * `>`, skipping quoted values as the parser does; -1 where it never ends.
 * `quoteOpen` is set where a quote never closes, which the parser reads as a
 * character and the tag pattern does not.
 */
function tagEnd(text: string, start: number, found: { quoteOpen: boolean }): number {
    for (let at = start + 1; at < text.length; at++) {
        const code = text.charCodeAt(at);
        if (code === GREATER_THAN) return at + 1;
        if (code === DOUBLE_QUOTE || code === SINGLE_QUOTE) {
            const close = text.indexOf(text[at], at + 1);
            if (close < 0) found.quoteOpen = true;
            else at = close;
        }
    }
    return -1;
}

/**
 * The text's sections, in saxen's top-level scan, which bpmn-moddle parses
 * with: at each `<` outside markup, `<![CDATA[`, `<!--` and `<?` run to the
 * first `]]>`, `-->` or `?>` from that `<` (so `<!-->` and `<?>` close at
 * once), and any other `<` to the first `>` outside quoted values, a
 * declaration (`<!DOCTYPE …>`) a section, a tag not. Where the parser may
 * read the text otherwise (`unreadable`), a section never closed runs to the
 * text's end.
 */
export function markupScan(text: string): MarkupScan {
    const sections: TextRange[] = [];
    const tags: number[] = [];
    let unreadable = false;
    for (let start = text.indexOf("<"); start >= 0;) {
        const second = text.charCodeAt(start + 1);
        let closer: string | undefined;
        if (second === BANG && text.startsWith("[CDATA[", start + 2)) closer = "]]>";
        else if (second === BANG && text.startsWith("--", start + 2)) closer = "-->";
        else if (second === QUESTION) closer = "?>";
        let end: number;
        if (closer !== undefined) {
            const close = text.indexOf(closer, start);
            end = close < 0 ? -1 : close + closer.length;
        } else {
            const found = { quoteOpen: false };
            end = tagEnd(text, start, found);
            const next = text.indexOf("<", start + 1);
            if (found.quoteOpen || (next >= 0 && (end < 0 || next < end))) unreadable = true;
            if (second !== BANG && !nameIsRead(text, start)) unreadable = true;
            if (end >= 0 && second !== BANG) {
                tags.push(start, end);
                start = next >= end || next < 0 ? next : text.indexOf("<", end);
                continue;
            }
        }
        if (end < 0) {
            unreadable = true;
            sections.push([start, text.length]);
            break;
        }
        sections.push([start, end]);
        start = text.indexOf("<", end);
    }
    return { sections, tags, unreadable };
}

/** The text's sections (`markupScan`). */
export const markupSections = (text: string): TextRange[] => markupScan(text).sections;

/** Each start, end and empty-element tag of `text`, in order, outside its sections (`markupSections`). */
export function* xmlTags(
    text: string,
    sections: readonly TextRange[] = markupSections(text),
): Generator<XmlTag> {
    for (const match of text.matchAll(TAG)) {
        if (isInsideRanges(sections, match.index)) continue;
        const qualifiedName = match[2];
        const rawAttributes = match[3] ?? "";
        const selfClosing = match[0].endsWith("/>");
        yield {
            localName: qualifiedName.slice(qualifiedName.lastIndexOf(":") + 1),
            attributes: rawAttributes.endsWith("/") ? rawAttributes.slice(0, -1) : rawAttributes,
            start: match.index,
            end: match.index + match[0].length,
            closing: match[1] === "/",
            selfClosing,
        };
    }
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

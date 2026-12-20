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

const SECTIONS = [
    ["<!--", "-->"],
    ["<![CDATA[", "]]>"],
    ["<?", "?>"],
] as const;

/**
 * The comments, CDATA sections and processing instructions of an XML text,
 * in one forward scan: an opener inside one opens nothing, and one that is
 * never closed runs to the text's end, as an XML reader reads it.
 */
export function markupSections(text: string): TextRange[] {
    const sections: TextRange[] = [];
    let bang = text.indexOf("<!");
    let question = text.indexOf("<?");
    while (bang >= 0 || question >= 0) {
        const at = question < 0 || (bang >= 0 && bang < question) ? bang : question;
        const section = SECTIONS.find(([open]) => text.startsWith(open, at));
        let next = at + 2;
        if (section) {
            const close = text.indexOf(section[1], at + section[0].length);
            next = close < 0 ? text.length : close + section[1].length;
            sections.push([at, next]);
        }
        if (bang >= 0 && bang < next) bang = text.indexOf("<!", next);
        if (question >= 0 && question < next) question = text.indexOf("<?", next);
    }
    return sections;
}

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

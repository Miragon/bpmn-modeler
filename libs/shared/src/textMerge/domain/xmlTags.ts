import { commentAndCdataRanges, isInsideRanges } from "@miragon/bpmn-modeler-types/domain";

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

/** Each start, end and empty-element tag of `text`, in order, outside comments and CDATA sections. */
export function* xmlTags(text: string): Generator<XmlTag> {
    const hidden = commentAndCdataRanges(text);
    for (const match of text.matchAll(TAG)) {
        if (isInsideRanges(hidden, match.index)) continue;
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

import { mergeTextsByLine, patchText } from "@miragon/bpmn-modeler-shared";

/** The three texts of one element as a snapshot writes it: one start tag, then its body lines. */
export interface ElementTexts {
    readonly base: string;
    /** The peer's (the document's) text. */
    readonly current: string;
    /** The page's text. */
    readonly incoming: string;
}

export interface ElementTextMerge {
    readonly text: string;
    /** Start-tag attributes both changed differently, and `#body` when the bodies clash: the peer's value is kept. */
    readonly peerWon: readonly string[];
}

interface ParsedElementText {
    readonly tagName: string;
    readonly attributes: ReadonlyMap<string, string>;
    readonly bodyLines: string;
}

export const BODY_PROPERTY = "#body";

/**
 * Merges the three texts of one element property by property: each start-tag
 * attribute by name, the body by line. A property both sides changed to
 * different values keeps the peer's value and is named. Undefined when a text
 * is not one element or the sides disagree on its tag.
 */
export function mergeElementTexts(texts: ElementTexts): ElementTextMerge | undefined {
    const base = parseElementText(texts.base);
    const current = parseElementText(texts.current);
    const incoming = parseElementText(texts.incoming);
    if (!base || !current || !incoming) return undefined;
    if (base.tagName !== current.tagName || current.tagName !== incoming.tagName) return undefined;

    const peerWon: string[] = [];
    const attributes = new Map<string, string>();
    for (const name of attributeNamesInOrder(current, incoming, base)) {
        const merged = threeWay(
            base.attributes.get(name),
            current.attributes.get(name),
            incoming.attributes.get(name),
        );
        if (merged.clash) peerWon.push(name);
        if (merged.value !== undefined) attributes.set(name, merged.value);
    }

    const body = mergedBody(base.bodyLines, current.bodyLines, incoming.bodyLines);
    if (body.clash) peerWon.push(BODY_PROPERTY);
    return { text: writeElementText(current.tagName, attributes, body.value), peerWon };
}

function threeWay(
    base: string | undefined,
    current: string | undefined,
    incoming: string | undefined,
): { readonly value: string | undefined; readonly clash: boolean } {
    if (current === incoming || incoming === base) return { value: current, clash: false };
    if (current === base) return { value: incoming, clash: false };
    return { value: current, clash: true };
}

function mergedBody(
    base: string,
    current: string,
    incoming: string,
): { readonly value: string; readonly clash: boolean } {
    if (current === incoming || incoming === base) return { value: current, clash: false };
    if (current === base) return { value: incoming, clash: false };
    const hunks = mergeTextsByLine(base, current, incoming, {
        sameOnce: true,
        slideDown: true,
        sameStartClash: true,
    });
    return hunks === undefined
        ? { value: current, clash: true }
        : { value: patchText(current, hunks), clash: false };
}

function attributeNamesInOrder(...texts: readonly ParsedElementText[]): string[] {
    return [...new Set(texts.flatMap((text) => [...text.attributes.keys()]))];
}

export function parseElementText(text: string): ParsedElementText | undefined {
    const open = /^<([\w:.-]+)/.exec(text);
    if (!open) return undefined;
    const tagName = open[1] as string;
    const startTagEnd = endOfStartTag(text);
    if (startTagEnd === undefined) return undefined;
    const startTag = text.slice(0, startTagEnd + 1);
    const selfClosing = startTag.endsWith("/>");
    const attributes = new Map<string, string>();
    for (const match of startTag.matchAll(/\s([^\s=/>]+)="([^"]*)"/g)) {
        attributes.set(match[1] as string, match[2] as string);
    }
    if (selfClosing) {
        return text.slice(startTagEnd + 1).trim() === ""
            ? { tagName, attributes, bodyLines: "" }
            : undefined;
    }
    const closing = `</${tagName}>`;
    const trimmed = text.trimEnd();
    if (!trimmed.endsWith(closing)) return undefined;
    const bodyLines = trimmed.slice(startTagEnd + 1, trimmed.length - closing.length);
    return { tagName, attributes, bodyLines: bodyLines.replace(/^\n/, "").replace(/\n$/, "") };
}

function endOfStartTag(text: string): number | undefined {
    let quote: string | undefined;
    for (let index = 0; index < text.length; index++) {
        const character = text[index];
        if (quote) {
            if (character === quote) quote = undefined;
        } else if (character === '"' || character === "'") {
            quote = character;
        } else if (character === ">") {
            return index;
        }
    }
    return undefined;
}

function writeElementText(
    tagName: string,
    attributes: ReadonlyMap<string, string>,
    bodyLines: string,
): string {
    const startTag = [
        tagName,
        ...[...attributes].map(([name, value]) => `${name}="${value}"`),
    ].join(" ");
    return bodyLines === "" ? `<${startTag} />` : `<${startTag}>\n${bodyLines}\n</${tagName}>`;
}

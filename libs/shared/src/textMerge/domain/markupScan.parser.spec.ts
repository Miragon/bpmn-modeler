// saxen ships no types; the shim lives outside src so the library build never sees it.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="../../../types/saxen.d.ts" />
import { Parser } from "saxen";
import { describe, expect, it } from "vitest";

import { statisticalCases } from "../../../../../vitest.shared";

import { markupScan, xmlTags } from "./xmlTags";

/**
 * The markup scan (`markupScan`) against the parser bpmn-moddle reads a text
 * with (saxen), on texts written to make them part: where the parser reads a
 * text without an error, the scan reads it as unreadable or finds the
 * sections and tags the parser does, in order; where the parser finds a
 * section or tag that never closes, the scan reads the text as unreadable.
 */

type Token = readonly [kind: string, text: string];

function parsed(text: string): { tokens: Token[]; error?: string } {
    const tokens: Token[] = [];
    let error: string | undefined;
    const parser = new Parser();
    parser
        .on("openTag", (name) => tokens.push(["open", name]))
        .on("closeTag", (name) => tokens.push(["close", name]))
        .on("comment", (content) => tokens.push(["comment", content]))
        .on("cdata", (content) => tokens.push(["cdata", content]))
        .on("question", (content) => tokens.push(["question", content]))
        .on("attention", (content) => tokens.push(["attention", content]))
        .on("error", (cause) => {
            error = cause.message;
        });
    parser.parse(text);
    return { tokens, error };
}

/** The scan's sections and the tags outside them, as the parser reports each. */
function scanned(text: string): { tokens: Token[]; unreadable: boolean } {
    const { sections, unreadable } = markupScan(text);
    const found: [number, Token][] = sections.map(([start, end]) => {
        const section = text.slice(start, end);
        // The parser cuts a section's content by fixed offsets, also where it closes at once.
        if (section.startsWith("<![CDATA["))
            return [start, ["cdata", text.substring(start + 9, end - 3)]];
        if (section.startsWith("<!--"))
            return [start, ["comment", text.substring(start + 4, end - 3)]];
        if (section.startsWith("<?")) return [start, ["question", section]];
        return [start, ["attention", section]];
    });
    for (const tag of xmlTags(text)) {
        const name = text.slice(tag.start + (tag.closing ? 2 : 1)).match(/^[^\s/>]*/)![0];
        if (!tag.closing) found.push([tag.start, ["open", name]]);
        if (tag.closing || tag.selfClosing) found.push([tag.start + 0.5, ["close", name]]);
    }
    return { tokens: found.sort(([a], [b]) => a - b).map(([, token]) => token), unreadable };
}

function seeded(seed: number): () => number {
    let state = seed;
    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
        mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
        return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
}

const FRAGMENTS = [
    "<a>",
    "</a>",
    "<b/>",
    '<c x="1"/>',
    "<c x='1'/>",
    "<!-- ",
    " -->",
    "-->",
    "<!--",
    "<!-->",
    "<!--->",
    "<?p ",
    "?>",
    "<?>",
    "<![CDATA[",
    "]]>",
    '"',
    "'",
    ">",
    "<",
    "x",
    " ",
    "\n",
    '<d name="a <!-- b"/>',
    "<d name='x <?y'/>",
    '<d n="<![CDATA[z"/>',
    '<e\n  f="g"/>',
    "<!DOCTYPE z>",
    "&lt;",
    "=",
    "<f",
    "/>",
    "<g h='>'/>",
];

/** A text of random fragments in a root, most of which the parser refuses. */
function fragmentText(random: () => number): string {
    const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)];
    const length = 1 + Math.floor(random() * 10);
    return `<r>${Array.from({ length }, () => pick(FRAGMENTS)).join("")}</r>`;
}

const VALUE_CHARS = ["a", " ", "<", ">", "!", "-", "?", "[", "]", "/", "=", "\n", "'", '"'];
const SECTION_CHARS = ["a", " ", "<", ">", "!", "-", "?", "[", "]", "/", "\n", "x=", '"', "'"];

/** A text built as a tree, which the parser mostly reads. */
function treeText(random: () => number, depth = 0): string {
    const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)];
    const run = (chars: readonly string[], max: number) =>
        Array.from({ length: Math.floor(random() * max) }, () => pick(chars)).join("");
    const value = () => {
        const quote = random() < 0.5 ? '"' : "'";
        return quote + run(VALUE_CHARS, 6).replaceAll(quote, "") + quote;
    };
    const children = depth > 2 ? 0 : Math.floor(random() * 4);
    const parts: string[] = [];
    for (let child = 0; child < children; child++) {
        const kind = random();
        if (kind < 0.15) parts.push(`<!--${run(SECTION_CHARS, 6)}-->`);
        else if (kind < 0.25) parts.push(`<![CDATA[${run(SECTION_CHARS, 6)}]]>`);
        else if (kind < 0.33) parts.push(`<?pi ${run(SECTION_CHARS, 5)}?>`);
        else if (kind < 0.45) parts.push(run(["t", " ", "\n", "&lt;", ">"], 5));
        else parts.push(treeText(random, depth + 1));
    }
    const name = pick(["a", "b", "x:c", "d.e", "f-g"]);
    const attributes = Array.from(
        { length: Math.floor(random() * 3) },
        (_, at) => `${pick([" ", "\n  "])}n${at}=${value()}`,
    ).join("");
    const body = parts.join(pick(["", "\n"]));
    return body === "" && random() < 0.5
        ? `<${name}${attributes}/>`
        : `<${name}${attributes}>${body}</${name}>`;
}

// Markup the parser reads in ways a line reader might not: subsets, closers in values, odd blanks and names.
const HOSTILE = [
    '<!DOCTYPE r [ <!ENTITY e "x"> ]>',
    "<!DOCTYPE r [ ]>",
    '<!DOCTYPE r SYSTEM "a>b">',
    "<!DOCTYPE r '<x>'>",
    "]]>",
    '<a x="-->"/>',
    "<a x='>'/>",
    '<a x=">" y="<!--"/>',
    "<?a <?b ?> ?>",
    "<!-- </r> -->",
    "<![CDATA[</r>]]>",
    "<a\tx='1'/>",
    "<a\r\nx='1'\r\n/>",
    "\r\n",
    "\uFEFF",
    "<a\u00A0x='1'/>",
    "<a\u2028x='1'/>",
    "&#60;",
    "<a/ >",
    "<a / >",
    "</a >",
    "<a x='1'y='2'/>",
    "<a x=1/>",
    "<a x/>",
    "<!x>",
    "<!>",
    "<![cdata[x]]>",
    "<!-x->",
    "<!-- a -- b -->",
    "< a/>",
    "<:a/>",
    "<_a/>",
    "<a;b/>",
    "<!---->",
    "<!--->-->",
    "<?x?>?>",
    "<![CDATA[]]]]>",
    "<a x='\"'/>",
    "<a x='\n'/>",
    "<a>",
    "</a>",
    "<b/>",
    "<",
    "<!--",
    "-->",
    "x",
];

/** A text of hostile fragments in a root, after a prolog of declarations, comments or a byte order mark. */
function hostileText(random: () => number): string {
    const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)];
    const prolog = Array.from({ length: Math.floor(random() * 3) }, () =>
        pick([...HOSTILE.slice(0, 4), "\uFEFF", "<?xml version='1.0'?>", "\n", "<!-- c -->"]),
    ).join("");
    const length = 1 + Math.floor(random() * 8);
    return `${prolog}<r>${Array.from({ length }, () => pick(HOSTILE)).join("")}</r>`;
}

const REVIEWED = [
    '<r><t id="T0" /><!---><s>a = 1\nb = 2\nc = 3</s></r>',
    '<r><t id="T0" /><!--><s>a = 1</s></r>',
    '<r><t id="T0" /><?><s>a = 1</s></r>',
    '<r><t id="T0" name="a &lt; b <!-- c" /><s>a</s><!-- d --></r>',
    "<r><t id='T0' name='a <!-- c' /><s>a</s></r>",
    '<r><t id="T0" name="x <?y" /><s>a</s></r>',
    '<r><t id="T0" name="x <![CDATA[y" /><s>a</s></r>',
];

const CORPUS = [
    ...REVIEWED,
    ...Array.from({ length: statisticalCases(1500) }, (_, at) => fragmentText(seeded(at + 1))),
    ...Array.from({ length: statisticalCases(1500) }, (_, at) => treeText(seeded(10_000 + at))),
    ...Array.from({ length: statisticalCases(3000) }, (_, at) => hostileText(seeded(50_000 + at))),
];

describe("the markup scan against the parser", () => {
    it("reads every text the parser reads alike, or as unreadable", () => {
        const apart: string[] = [];
        let readAlike = 0;
        for (const text of CORPUS) {
            const parser = parsed(text);
            const scan = scanned(text);
            if (parser.error?.startsWith("unclosed") && !scan.unreadable) apart.push(text);
            if (parser.error !== undefined || scan.unreadable) continue;
            readAlike++;
            if (JSON.stringify(scan.tokens) !== JSON.stringify(parser.tokens)) apart.push(text);
        }
        expect(apart).toEqual([]);
        // About two in five texts are read alike, at the full and the mutation count.
        expect(readAlike).toBeGreaterThan(CORPUS.length / 3);
    });
});

import type { TextRange } from "@miragon/bpmn-modeler-types/domain";

import { markupSections, type XmlTag, xmlTags } from "./xmlTags";

// No XML text holds U+0001, so a masked section reads as text that is neither markup nor blank.
export const MASKED = "\u0001";

/**
 * A text read once, lexically, for every reader of its structure: a line
 * of a comment, a CDATA section or a processing instruction cannot be read on
 * its own, so no reader scans a line as written.
 */
export interface TextReading {
    /** The text's lines, split at each line feed. */
    readonly lines: readonly string[];
    /**
     * Each line as read: each character of a section but a line break
     * `MASKED`, a line blank inside one as `MASKED`. Scanned on its own, a
     * line as read holds the markup the whole text's reading has on it, but
     * for a tag that runs on past its line.
     */
    readonly read: readonly string[];
    /** The sections each line holds a part of, by their place in the text. */
    readonly sectionsOn: readonly (readonly number[])[];
    /** The tags outside sections, in order. */
    readonly tags: readonly XmlTag[];
    /** The line each of `tags` starts on. */
    readonly tagLines: readonly number[];
    /** The values of the `id` attributes on each line, outside sections. */
    readonly idsOn: readonly (readonly string[])[];
}

const NONE: readonly never[] = [];

const ATTRIBUTE = /\s([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** Each line's sections and the line as read, where the text holds a section. */
function readLines(text: string, lines: readonly string[], sections: readonly TextRange[]) {
    if (sections.length === 0) return { read: lines, sectionsOn: lines.map(() => NONE) };
    const sectionsOn: number[][] = [];
    let start = 0;
    let first = 0;
    const read = lines.map((line) => {
        // The line's break counts: a blank line inside a section holds a part of it.
        const end = start + line.length;
        while (sections[first]?.[1] <= start) first++;
        const on: number[] = [];
        let masked = line;
        for (let at = first; at < sections.length && sections[at][0] <= end; at++) {
            const from = Math.max(sections[at][0], start) - start;
            const to = Math.min(sections[at][1], end) - start;
            masked = masked.slice(0, from) + MASKED.repeat(to - from) + masked.slice(to);
            on.push(at);
        }
        start = end + 1;
        sectionsOn.push(on);
        return on.length === 0 ? line : masked || MASKED;
    });
    return { read, sectionsOn };
}

/** The line of each offset asked in rising order. */
function lineCursor(text: string): (offset: number) => number {
    let line = 0;
    let lineEnd = text.indexOf("\n");
    return (offset) => {
        while (lineEnd >= 0 && lineEnd < offset) {
            line++;
            lineEnd = text.indexOf("\n", lineEnd + 1);
        }
        return line;
    };
}

/** The values of each line's `id` attributes, placed by where each attribute stands. */
function idsByLine(text: string, lineCount: number, tags: readonly XmlTag[]): string[][] {
    const ids: string[][] = [];
    const lineAt = lineCursor(text);
    for (const tag of tags) {
        if (tag.closing || !tag.attributes.includes("id")) continue;
        const attributesAt = tag.end - (tag.selfClosing ? 2 : 1) - tag.attributes.length;
        for (const attribute of tag.attributes.matchAll(ATTRIBUTE)) {
            if (attribute[1] === "id") {
                (ids[lineAt(attributesAt + attribute.index)] ??= []).push(
                    attribute[2] ?? attribute[3],
                );
            }
        }
    }
    return Array.from({ length: lineCount }, (_, at) => ids[at] ?? NONE);
}

function readText(text: string): TextReading {
    const lines = text.split("\n");
    const sections = markupSections(text);
    const tags = [...xmlTags(text, sections)];
    const lineAt = lineCursor(text);
    return {
        lines,
        ...readLines(text, lines, sections),
        tags,
        tagLines: tags.map((tag) => lineAt(tag.start)),
        idsOn: idsByLine(text, lines.length, tags),
    };
}

/** The characters of the sections on a line, trimmed; empty for a line that holds none. */
export function sectionTextOn(reading: TextReading, line: number): string {
    if (reading.sectionsOn[line].length === 0) return "";
    const [own, read] = [reading.lines[line], reading.read[line]];
    let section = "";
    for (let at = 0; at < own.length; at++) if (read[at] === MASKED) section += own[at];
    return section.trim();
}

// A crossing merge reads base, ours, theirs and the merged text, the gate the same four.
const RECENT = 4;
const recent = new Map<string, TextReading>();

/** The text's reading (`TextReading`), read once for the merge and the gate that judge it. */
export function textReading(text: string): TextReading {
    let reading = recent.get(text);
    if (reading) {
        recent.delete(text);
    } else {
        reading = readText(text);
        if (recent.size === RECENT) recent.delete(recent.keys().next().value!);
    }
    recent.set(text, reading);
    return reading;
}

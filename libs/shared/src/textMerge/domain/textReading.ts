import type { TextRange } from "@miragon/bpmn-modeler-types/domain";

import { markupSections } from "./xmlTags";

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
     * line as read holds the markup the whole text has on it, but for a tag
     * that runs on past its line.
     */
    readonly read: readonly string[];
    /** The sections each line holds a part of, by their place in the text. */
    readonly sectionsOn: readonly (readonly number[])[];
    /** The values of the `id` attributes on a line as read, read on first asking. */
    idsOn(line: number): readonly string[];
}

const NONE: readonly never[] = [];

const ID_ATTRIBUTES = /\sid=(?:"([^"]*)"|'([^']*)')/g;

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

function readText(text: string): TextReading {
    const lines = text.split("\n");
    const { read, sectionsOn } = readLines(text, lines, markupSections(text));
    // A merge asks for the ids of few lines: those both texts hold once, and the changed ones.
    const ids = new Map<number, readonly string[]>();
    const idsOn = (line: number) => {
        let found = ids.get(line);
        if (found === undefined) {
            const matches = read[line].includes("id=")
                ? [...read[line].matchAll(ID_ATTRIBUTES)]
                : [];
            found =
                matches.length === 0 ? NONE : matches.map(([, double, single]) => double ?? single);
            ids.set(line, found);
        }
        return found;
    };
    return { lines, read, sectionsOn, idsOn };
}

/** The characters of the sections on a line, trimmed; empty for a line that holds none. */
export function sectionTextOn(reading: TextReading, line: number): string {
    if (reading.sectionsOn[line].length === 0) return "";
    const [own, read] = [reading.lines[line], reading.read[line]];
    let section = "";
    for (let at = 0; at < own.length; at++) if (read[at] === MASKED) section += own[at];
    return section.trim();
}

// A crossing merge reads base, ours and theirs, and their route sides where it derives routes.
const RECENT = 8;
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

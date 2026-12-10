// A host log can end up in a bug report, so a long value is not written in full.
const MAX_QUOTED_LENGTH = 80;

/** `text` in quotes on one line, cut to fit a log line; `undefined` without a text. */
export function quoted(text: string | undefined): string | undefined {
    if (text === undefined) {
        return undefined;
    }
    const line = text.replace(/\s*\n\s*/g, " ");
    return line.length > MAX_QUOTED_LENGTH
        ? `"${line.slice(0, MAX_QUOTED_LENGTH - 1)}…"`
        : `"${line}"`;
}

export const FAILED = "the re-import failed";

export function goneReason(elementId: string): string {
    return `the re-imported diagram no longer has ${elementId}`;
}

export function changedReason(elementId: string): string {
    return `the re-imported diagram changed ${elementId}`;
}

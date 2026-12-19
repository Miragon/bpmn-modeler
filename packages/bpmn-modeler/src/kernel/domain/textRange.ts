/** A selection in an editor's text as character offsets; a caret when both are equal. */
export interface TextRange {
    readonly start: number;
    readonly end: number;
}

/** `range` inside a text of `length` characters; no range is a caret at the end. */
export function clampedRange(range: TextRange | undefined, length: number): TextRange {
    const start = Math.min(range?.start ?? length, length);
    return { start, end: Math.max(start, Math.min(range?.end ?? length, length)) };
}

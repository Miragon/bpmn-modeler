import type { MergeRefusal } from "../../../../../libs/modeler-core/src/editorSession/domain/documentWrite";

/** One entry of a VS Code log file, with its continuation lines. */
export interface LogLine {
    readonly at: number;
    readonly level: string;
    readonly text: string;
}

const ENTRY = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)\.(\d{3}) \[(\w+)\] ?(.*)$/;

/**
 * VS Code writes local time. `timezoneOffsetMinutes` is the writer's
 * `Date.prototype.getTimezoneOffset()`, so `at` is epoch milliseconds.
 */
export function parseVsCodeLog(text: string, timezoneOffsetMinutes: number): LogLine[] {
    const lines: LogLine[] = [];
    for (const raw of text.split(/\r?\n/)) {
        const match = ENTRY.exec(raw);
        if (match) {
            const [, year, month, day, hour, minute, second, millis, level, message] = match;
            const local = Date.UTC(+year, +month - 1, +day, +hour, +minute, +second, +millis);
            lines.push({ at: local + timezoneOffsetMinutes * 60_000, level, text: message });
        } else if (raw && lines.length > 0) {
            const last = lines[lines.length - 1];
            lines[lines.length - 1] = { ...last, text: `${last.text}\n${raw}` };
        }
    }
    return lines;
}

export function linesBetween(lines: readonly LogLine[], from: number, to: number): LogLine[] {
    return lines.filter(({ at }) => at >= from && at <= to);
}

/** VS Code refused a workspace edit made against an older version of its document, whoever sent it. */
export function isEditRefusal({ text }: LogLine): boolean {
    return /IGNORING workspace edit/.test(text) && /has changed in the meantime/.test(text);
}

/** A save that failed with its error handler on, the one that shows the user a notice. */
export function isSaveError({ text }: LogLine): boolean {
    return /handleSaveError\(.*\) - exit - resulted in a save error/.test(text);
}

export function isFileModifiedSince(line: LogLine): boolean {
    return isSaveError(line) && /File Modified Since|is newer/i.test(line.text);
}

/**
 * Our host's line for a write VS Code refused: dropped (droppedEditLogLine,
 * cause writeRefused) or merged after an outside change (refusedForOutsideChangeLogLine).
 */
export function isOurRefusedWrite({ text }: LogLine): boolean {
    return /was not written: the editor refused the write|the editor refused a write made against revision/.test(
        text,
    );
}

/** A warning or an error in our output channel. */
export function isOurWarning({ level }: LogLine): boolean {
    return level === "warning" || level === "error";
}

/** Why the host did not write our edit, as its log line says; `null` where the line does not say. */
export type DropReason = MergeRefusal | "staleUnmerged" | "writeRefused";

/** One edit of ours that did not reach the document: dropped by the host, or lost in the page. */
export interface OurDroppedEdit {
    readonly source: "host" | "page";
    readonly reason: DropReason | null;
}

// The clauses of droppedEditLogLine, in the order they are tried: a merge refusal names its reason.
const HOST_DROP_REASONS: readonly (readonly [RegExp, DropReason])[] = [
    [/no text of that revision is kept/, "noBase"],
    [/touch the same lines/, "sameLines"],
    [/more than \d+ line edits/, "lineBound"],
    [/merged, it would not be a valid/, "invalidMerge"],
    [/the documentation or the bend points of one element/, "sameProperty"],
    [/current content is not a valid/, "unreadableDocument"],
    [/kept changing while it was merged/, "keptChanging"],
    [/the editor refused the write/, "writeRefused"],
    [/it was made against revision/, "staleUnmerged"],
];

/**
 * A host drop is droppedEditLogLine's warning; any other warning of our
 * channel during a try is taken as the page's report of a lost edit.
 */
export function ourDroppedEditOf(line: LogLine): OurDroppedEdit | null {
    if (!isOurWarning(line)) return null;
    if (!/was not written/.test(line.text)) return { source: "page", reason: null };
    const reason = HOST_DROP_REASONS.find(([pattern]) => pattern.test(line.text))?.[1] ?? null;
    return { source: "host", reason };
}

/**
 * The try's drop of ours and its log line's time: the host's drop where it
 * logged one, else the page's first warning, which an unrelated warning can be.
 */
export function ourDropOf(
    lines: readonly LogLine[],
): { readonly at: number; readonly drop: OurDroppedEdit } | null {
    const drops = lines.flatMap((line) => {
        const drop = ourDroppedEditOf(line);
        return drop ? [{ at: line.at, drop }] : [];
    });
    return drops.find(({ drop }) => drop.source === "host") ?? drops[0] ?? null;
}

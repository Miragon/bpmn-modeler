import {
    formatErrors,
    unreadableText,
    type UnreadableTextError,
} from "@miragon/bpmn-modeler-types/domain";

/** Where the import guard rejected a text: at the parser, or at the importer's structural checks. */
export type RejectionStage = "notWellFormed" | "nothingToDraw";

/** The import guard's answer for one text; only an accepted one reaches the import. */
export type DiagramTextVerdict<Parsed> =
    { readonly kind: "accepted"; readonly xml: string; readonly parsed: Parsed } | RejectedText;

export interface RejectedText {
    readonly kind: "rejected";
    readonly stage: RejectionStage;
    readonly error: UnreadableTextError;
}

const STAGE_LINE: Record<RejectionStage, string> = {
    notWellFormed: "The editor cannot parse the text",
    nothingToDraw: "The text has no diagram the editor can draw",
};

// A text with no process yields one warning per shape, thousands on a large model.
const SHOWN_WARNINGS = 10;

/** bpmn-js's import warnings for a log line: the first ten by their message, then how many more. */
export function describeImportWarnings(warnings: readonly unknown[]): string {
    const shown = formatErrors(warnings.slice(0, SHOWN_WARNINGS));
    const more = warnings.length - SHOWN_WARNINGS;
    return more > 0 ? `${shown}\n- and ${more} more` : shown;
}

export function rejectedText(
    stage: RejectionStage,
    upstreamMessage: string,
    warnings: readonly unknown[],
    cause: unknown,
): RejectedText {
    return {
        kind: "rejected",
        stage,
        error: unreadableText(
            `${STAGE_LINE[stage]}: ${upstreamMessage}${describeImportWarnings(warnings)}`,
            cause,
        ),
    };
}

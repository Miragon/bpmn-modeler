import { ActionNotice } from "../../kernel/domain/actionNotice";
import { writeBaseRevision } from "./documentWrite";
import { DroppedEditCause, DroppedEdits, WriteLossCause } from "./droppedEdit";

export const DROPPED_EDIT_NOTICE_ID = "droppedEdit";
export const SHOW_LOG_LABEL = "Show Log";

export type DroppedEditNoticeAction = "showLog";

/** Where the core's write came from: the page's own sync, or the flush before a save. */
export type UnwrittenEditSource = "sync" | "save";

export interface UnwrittenEditDetail {
    readonly via: UnwrittenEditSource;
    readonly documentRevision?: number;
    readonly hostRevision?: number;
}

// A stale revision never says who changed the file: the user's own text
// editor, an undo, format-on-save or Git cause one as often as a peer.
const ONE_EDIT: Record<DroppedEditCause, (fileName: string) => string> = {
    staleRevision: (fileName) =>
        `Your last edit in ${fileName} was discarded: the file changed at the same time, and the editor now shows the file's content.`,
    writeRefused: (fileName) => `Your last edit in ${fileName} could not be written to the file.`,
    exportFailed: (fileName) =>
        `Your last edit in ${fileName} could not be written to the file: the editor could not export it.`,
};

const SEVERAL_EDITS: Record<DroppedEditCause, (fileName: string) => string> = {
    staleRevision: (fileName) =>
        `Some of your recent edits in ${fileName} were discarded: the file changed at the same time, and the editor now shows the file's content.`,
    writeRefused: (fileName) =>
        `Some of your recent edits in ${fileName} could not be written to the file.`,
    exportFailed: (fileName) =>
        `Some of your recent edits in ${fileName} could not be written to the file: the editor could not export it.`,
};

/**
 * The one notice for a window of dropped edits. It names no count: one edit
 * can be dropped twice, by its sync and by the save flush of the same content.
 */
export function droppedEditNotice(
    fileName: string,
    drops: DroppedEdits,
): ActionNotice<DroppedEditNoticeAction> {
    const [{ cause }] = drops;
    const message = drops.some((drop) => drop.cause !== cause)
        ? `Some of your recent edits in ${fileName} did not reach the file. The log lists them.`
        : (drops.length === 1 ? ONE_EDIT : SEVERAL_EDITS)[cause](fileName);
    return {
        id: DROPPED_EDIT_NOTICE_ID,
        tone: "warning",
        message,
        actions: [{ label: SHOW_LOG_LABEL, value: "showLog" }],
    };
}

const SOURCE_TEXT: Record<UnwrittenEditSource, string> = {
    sync: "the editor's sync",
    save: "the save flush",
};

const LOG_REASON: Record<WriteLossCause, (detail: UnwrittenEditDetail) => string> = {
    staleRevision: ({ documentRevision, hostRevision }) => {
        const base = writeBaseRevision(documentRevision);
        // The host can count an outside change before the core hears of it.
        const now =
            hostRevision === undefined || hostRevision === base
                ? "the document changed since"
                : `the document is at revision ${hostRevision}`;
        return `it was made against revision ${base}, and ${now}`;
    },
    writeRefused: () => "the editor refused the write",
};

/** The output-channel line for one edit the host did not write; a failed export is logged by the page. */
export function droppedEditLogLine(
    fileName: string,
    cause: WriteLossCause,
    detail: UnwrittenEditDetail,
): string {
    return `${fileName}: an edit from ${SOURCE_TEXT[detail.via]} was not written: ${LOG_REASON[cause](detail)}.`;
}

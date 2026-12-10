import { ActionNotice } from "../../kernel/domain/actionNotice";
import { writeBaseRevision } from "./documentWrite";
import {
    DroppedEditCause,
    DroppedEdits,
    PageDroppedEdit,
    PageLossCause,
    WriteLossCause,
} from "./droppedEdit";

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
    importFailed: (fileName) =>
        `Your last edit in ${fileName} was discarded: the editor could not show the file's new content.`,
    // Not "your": the editor and add-ons run commands through the same stack.
    commandFailed: (fileName) =>
        `An edit in ${fileName} failed and was stopped: what it changed before it failed stays in the diagram.`,
};

const SEVERAL_EDITS: Record<DroppedEditCause, (fileName: string) => string> = {
    staleRevision: (fileName) =>
        `Some of your recent edits in ${fileName} were discarded: the file changed at the same time, and the editor now shows the file's content.`,
    writeRefused: (fileName) =>
        `Some of your recent edits in ${fileName} could not be written to the file.`,
    exportFailed: (fileName) =>
        `Some of your recent edits in ${fileName} could not be written to the file: the editor could not export it.`,
    importFailed: (fileName) =>
        `Some of your recent edits in ${fileName} were discarded: the editor could not show the file's new content.`,
    commandFailed: (fileName) =>
        `Some edits in ${fileName} failed and were stopped: what they changed before they failed stays in the diagram.`,
};

// A notice is read at a glance, so a name or a text is cut far shorter than in the log.
const MAX_SHOWN_LENGTH = 40;
const MAX_NAMED_ELEMENTS = 3;

function shown(text: string | undefined): string | undefined {
    const line = text?.replace(/\s+/g, " ").trim();
    if (!line) return undefined;
    return line.length > MAX_SHOWN_LENGTH ? `${line.slice(0, MAX_SHOWN_LENGTH - 1)}…` : line;
}

/** The element as the user knows it: its name in quotes, else its id. */
function elementLabel({ elementId, elementName }: PageDroppedEdit["lost"]): string | undefined {
    const name = shown(elementName);
    return name === undefined ? shown(elementId) : `"${name}"`;
}

const LOST_EDIT_SUBJECT: Record<
    PageDroppedEdit["lost"]["edit"],
    (text: string | undefined, element: string | undefined) => string
> = {
    labelEdit: (text, element) =>
        `Your label${text ? ` "${text}"` : ""}${element ? ` for ${element}` : ""}`,
    panelInput: (text, element) =>
        `Your input${text ? ` "${text}"` : ""}${element ? ` for ${element}` : ""}`,
    gesture: (_text, element) => `Your drag${element ? ` of ${element}` : ""}`,
    command: (_text, element) => `An edit${element ? ` of ${element}` : ""}`,
};

const LOST_EDIT_VERB: Record<PageDroppedEdit["lost"]["edit"], string> = {
    labelEdit: "was discarded",
    panelInput: "was discarded",
    gesture: "was ended",
    command: "failed and was stopped",
};

const LOST_EDIT_REASON: Record<PageLossCause, string> = {
    staleRevision: "the file changed at the same time, and the editor now shows the file's content",
    importFailed: "the editor could not show the file's new content",
    commandFailed: "what it changed before it failed stays in the diagram",
};

function lostEditSentence(fileName: string, { cause, lost }: PageDroppedEdit): string {
    const subject = LOST_EDIT_SUBJECT[lost.edit](shown(lost.text), elementLabel(lost));
    return `${subject} in ${fileName} ${LOST_EDIT_VERB[lost.edit]}: ${LOST_EDIT_REASON[cause]}.`;
}

/** The file, with the elements the drops name: `order.bpmn (on "A", "B" and 2 more)`. */
function fileWithElements(fileName: string, drops: DroppedEdits): string {
    const labels = [
        ...new Set(
            drops
                .map((drop) => drop.lost && elementLabel(drop.lost))
                .filter((label): label is string => label !== undefined),
        ),
    ];
    if (labels.length === 0) return fileName;
    const named = labels.slice(0, MAX_NAMED_ELEMENTS);
    const more = labels.length - named.length;
    const list =
        more > 0
            ? `${named.join(", ")} and ${more} more`
            : named.length === 1
              ? named[0]
              : `${named.slice(0, -1).join(", ")} and ${named[named.length - 1]}`;
    return `${fileName} (on ${list})`;
}

/**
 * The one notice for a window of dropped edits. It names no count: one edit
 * can be dropped twice, by its sync and by the save flush of the same content.
 */
export function droppedEditNotice(
    fileName: string,
    drops: DroppedEdits,
): ActionNotice<DroppedEditNoticeAction> {
    const [first] = drops;
    const { cause } = first;
    let message: string;
    if (drops.some((drop) => drop.cause !== cause)) {
        message = `Some of your recent edits in ${fileName} did not reach the file. The log lists them.`;
    } else if (drops.length === 1) {
        message = first.lost ? lostEditSentence(fileName, first) : ONE_EDIT[cause](fileName);
    } else {
        message = SEVERAL_EDITS[cause](fileWithElements(fileName, drops));
    }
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

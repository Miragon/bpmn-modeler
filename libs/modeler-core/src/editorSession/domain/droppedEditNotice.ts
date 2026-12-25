import { MAX_LINE_EDITS } from "@miragon/bpmn-modeler-shared";

import { ActionNotice } from "../../kernel/domain/actionNotice";
import { EditedElement, MergeRefusal, writeBaseRevision } from "./documentWrite";
import {
    DroppedEdit,
    DroppedEditCause,
    DroppedEdits,
    HostDroppedEdit,
    PageDroppedEdit,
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
    readonly refusedMerge?: MergeRefusal;
    /** Only a part of the edit was refused; the rest was merged. */
    readonly inPart?: boolean;
    readonly editedElements?: readonly EditedElement[];
}

interface ForOneAndSeveral {
    readonly one: string;
    readonly several: string;
}

function same(text: string): ForOneAndSeveral {
    return { one: text, several: text };
}

const DISCARDED: ForOneAndSeveral = { one: "was discarded", several: "were discarded" };

interface CauseWording {
    /** The one edit, by the element it changed where known. */
    readonly oneEdit?: (named: string | undefined) => string;
    /** What became of the edits. */
    readonly outcome: ForOneAndSeveral;
    /** Why, where the outcome does not say it. */
    readonly reason?: ForOneAndSeveral;
    /** Not "your": the editor and add-ons run commands through the same stack. */
    readonly notOnlyTheUsers?: true;
    /** Said after the reason where the editor imported the file's content. */
    readonly whenFileShown?: string;
}

function scriptEdit(named: string | undefined): string {
    return `Your edit of ${named ? `the script of ${named}` : "a script"}`;
}

// A stale revision never says who changed the file: the user's own text
// editor, an undo, format-on-save or Git cause one as often as a peer.
const WORDING: Record<DroppedEditCause, CauseWording> = {
    staleRevision: {
        outcome: DISCARDED,
        reason: same("the file changed at the same time"),
        whenFileShown: "the editor now shows the file's content",
    },
    writeRefused: { outcome: same("could not be written to the file") },
    scriptRefused: {
        oneEdit: scriptEdit,
        outcome: { one: "was not written", several: "were not written" },
        reason: {
            one: "the file's script changed at the same time, and the script tab now shows the file's script",
            several:
                "the file's scripts changed at the same time, and their tabs now show the file's scripts",
        },
    },
    scriptUnwritten: {
        oneEdit: scriptEdit,
        outcome: same("could not be written to the file"),
        reason: {
            one: "the script tab still shows it",
            several: "their script tabs still show them",
        },
    },
    exportFailed: {
        outcome: same("could not be written to the file"),
        reason: same("the editor could not export it"),
    },
    importFailed: {
        outcome: DISCARDED,
        reason: same("the editor could not show the file's new content"),
    },
    commandFailed: {
        outcome: { one: "failed and was stopped", several: "failed and were stopped" },
        reason: {
            one: "what it changed before it failed stays in the diagram",
            several: "what they changed before they failed stays in the diagram",
        },
        notOnlyTheUsers: true,
    },
    // The host applies edits through the page too, such as element ids or a script sent back.
    documentUnreadable: {
        outcome: { one: "was not applied", several: "were not applied" },
        reason: same(
            "the editor cannot read the file's current content, so the diagram is read-only until it can",
        ),
        notOnlyTheUsers: true,
    },
};

function sentence(subject: string, outcome: string, reason: string | undefined): string {
    return `${subject} ${outcome}${reason ? `: ${reason}` : ""}.`;
}

/** The cause's reason, and what the editor shows now where every drop's page imported the file. */
function reasonFor(
    cause: DroppedEditCause,
    count: keyof ForOneAndSeveral,
    drops: readonly DroppedEdit[],
): string | undefined {
    const { reason, whenFileShown } = WORDING[cause];
    const shownFile = whenFileShown && drops.every((drop) => !drop.fileNotShown);
    return shownFile ? `${reason?.[count]}, and ${whenFileShown}` : reason?.[count];
}

function oneEdit(fileName: string, drop: HostDroppedEdit): string {
    const { cause, elements = [] } = drop;
    const named = elementList(labelsOf(elements));
    const edit = WORDING[cause].oneEdit?.(named) ?? `Your last edit${named ? ` of ${named}` : ""}`;
    return sentence(
        `${edit} in ${fileName}`,
        WORDING[cause].outcome.one,
        reasonFor(cause, "one", [drop]),
    );
}

function severalEdits(file: string, drops: DroppedEdits): string {
    const { cause } = drops[0];
    const { outcome, notOnlyTheUsers } = WORDING[cause];
    const edits = notOnlyTheUsers ? "Some edits" : "Some of your recent edits";
    return sentence(`${edits} in ${file}`, outcome.several, reasonFor(cause, "several", drops));
}

// A notice is read at a glance, so a name or a text is cut far shorter than in the log.
const MAX_SHOWN_LENGTH = 40;
const MAX_NAMED_ELEMENTS = 3;

function shown(text: string | undefined): string | undefined {
    const line = text?.replace(/\s+/g, " ").trim();
    if (!line) return undefined;
    return line.length > MAX_SHOWN_LENGTH ? `${line.slice(0, MAX_SHOWN_LENGTH - 1)}…` : line;
}

/** The element as the user knows it: its name in quotes, else its id. */
function elementLabel({ elementId, elementName }: Partial<EditedElement>): string | undefined {
    const name = shown(elementName);
    return name === undefined ? shown(elementId) : `"${name}"`;
}

function labelsOf(elements: readonly Partial<EditedElement>[]): string[] {
    return [
        ...new Set(
            elements
                .map((element) => elementLabel(element))
                .filter((label): label is string => label !== undefined),
        ),
    ];
}

/** `"A", "B" and 2 more`, or `undefined` for no label. */
function elementList(labels: readonly string[]): string | undefined {
    if (labels.length === 0) return undefined;
    const named = labels.slice(0, MAX_NAMED_ELEMENTS);
    const more = labels.length - named.length;
    if (more > 0) return `${named.join(", ")} and ${more} more`;
    return named.length === 1
        ? named[0]
        : `${named.slice(0, -1).join(", ")} and ${named[named.length - 1]}`;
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
    // A RefusedEdit carries text only for a label.
    refusedEdit: (text, element) =>
        text
            ? `Your label "${text}"${element ? ` for ${element}` : ""}`
            : `An edit${element ? ` of ${element}` : ""}`,
};

const LOST_EDIT_OUTCOME: Record<PageDroppedEdit["lost"]["edit"], string> = {
    labelEdit: DISCARDED.one,
    panelInput: DISCARDED.one,
    gesture: "was ended",
    command: WORDING.commandFailed.outcome.one,
    refusedEdit: WORDING.documentUnreadable.outcome.one,
};

function lostEditSentence(fileName: string, drop: PageDroppedEdit): string {
    const { cause, lost } = drop;
    const subject = LOST_EDIT_SUBJECT[lost.edit](shown(lost.text), elementLabel(lost));
    return sentence(
        `${subject} in ${fileName}`,
        LOST_EDIT_OUTCOME[lost.edit],
        reasonFor(cause, "one", [drop]),
    );
}

function elementsOf(drop: DroppedEdit): readonly Partial<EditedElement>[] {
    return drop.lost ? [drop.lost] : (drop.elements ?? []);
}

/** The file, with the elements the drops name: `order.bpmn (on "A", "B" and 2 more)`. */
function fileWithElements(fileName: string, drops: DroppedEdits): string {
    const list = elementList(labelsOf(drops.flatMap(elementsOf)));
    return list ? `${fileName} (on ${list})` : fileName;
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
        message = first.lost ? lostEditSentence(fileName, first) : oneEdit(fileName, first);
    } else {
        message = severalEdits(fileWithElements(fileName, drops), drops);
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

const MERGE_REFUSAL_LOG: Record<MergeRefusal, string> = {
    noBase: "the text it was made on is not known",
    sameLines:
        "it and the document's change touch the same lines, and the document's change was kept",
    lineBound: `one of the changes takes more than ${MAX_LINE_EDITS} line edits`,
    invalidMerge:
        "merged, it would not be a valid BPMN diagram, would change its engine, would draw a connection off its shapes or would move a change into another element",
    sameProperty:
        "it and the document's change both changed the same property of one element, and the document's change was kept",
    unreadableDocument: "the document's current content is not a valid BPMN diagram",
    keptChanging: "the document kept changing while it was merged",
};

function mergeRefusalClause({
    refusedMerge,
    inPart,
    editedElements = [],
}: UnwrittenEditDetail): string {
    if (!refusedMerge) return "";
    const changed = editedElements.length
        ? `. It changed ${editedElements.map(({ elementId }) => elementId).join(", ")}`
        : "";
    const rest = inPart ? ". The rest of the edit was merged" : "";
    return `; it was not merged: ${MERGE_REFUSAL_LOG[refusedMerge]}${changed}${rest}`;
}

const LOG_REASON: Record<WriteLossCause, (detail: UnwrittenEditDetail) => string> = {
    staleRevision: (detail) => {
        const { documentRevision, hostRevision } = detail;
        const base = writeBaseRevision(documentRevision);
        // The host can count an outside change before the core hears of it.
        const now =
            hostRevision === undefined || hostRevision === base
                ? "the document changed since"
                : `the document is at revision ${hostRevision}`;
        return `it was made against revision ${base}, and ${now}${mergeRefusalClause(detail)}`;
    },
    writeRefused: () => "the editor refused the write",
};

/** The output-channel line for one edit the host did not write; a failed export is logged by the page. */
export function droppedEditLogLine(
    fileName: string,
    cause: WriteLossCause,
    detail: UnwrittenEditDetail,
): string {
    const edit = detail.inPart ? "part of an edit" : "an edit";
    return `${fileName}: ${edit} from ${SOURCE_TEXT[detail.via]} was not written: ${LOG_REASON[cause](detail)}.`;
}

/** The output-channel line for one write the host refused because the document changed while it was written. */
export function refusedForOutsideChangeLogLine(
    fileName: string,
    writeRevision: number,
    documentRevision: number,
): string {
    return `${fileName}: the editor refused a write made against revision ${writeRevision}: the file changed to revision ${documentRevision} while it was written.`;
}

/**
 * Why the core did not write a script tab's edit: the script changed outside,
 * it is gone, the host refused the write, the write failed, or no page took
 * the edit where the core writes no document. The last three are tried again.
 */
export type UnwrittenScriptEdit = "refused" | "gone" | "writeRefused" | "failed" | "unserved";

const TRIED_AGAIN = "it is tried again when the page loads and before a save or deploy";

const SCRIPT_EDIT_LOG_REASON: Record<UnwrittenScriptEdit, (elementId: string) => string> = {
    refused: (elementId) =>
        `the document's script of ${elementId} changed since the tab last matched it; the tab now shows the document's script`,
    gone: (elementId) => `the document has no script of ${elementId} any more; its tab was closed`,
    writeRefused: () => `the document did not take the write; ${TRIED_AGAIN}`,
    failed: () => `the write failed; ${TRIED_AGAIN}`,
    unserved: () =>
        `no editor page took it, and the core writes no script into this document; ${TRIED_AGAIN}`,
};

/** The output-channel line for a script tab's edit the core did not write. */
export function scriptEditLogLine(
    fileName: string,
    elementId: string,
    reason: UnwrittenScriptEdit,
): string {
    return `${fileName}: an edit from a script tab was not written: ${SCRIPT_EDIT_LOG_REASON[reason](elementId)}.`;
}

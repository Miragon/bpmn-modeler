import type {
    EditingLockReason,
    LostInput,
    PageEditLoss,
} from "@miragon/bpmn-modeler-types/domain";

import { refusedEditWarning } from "./editingLock";
import type { LocalEditKind } from "./localEditStep";
import { type LocalInputLoss, localInputLossWarning } from "./localInputLoss";
import { type StoppedCommand, stoppedCommandWarning } from "./stoppedCommand";

/** An edit of the user's that never reached the diagram, or was stopped while it ran. */
export type LostEditReport = PageEditLoss & {
    /** The line `onWarning` gets for the same loss. */
    readonly warning: string;
};

const LOST_INPUT_REASON = {
    imported: "outsideChange",
    gone: "outsideChange",
    changed: "outsideChange",
    unknownDrag: "outsideChange",
    failed: "importFailed",
} as const satisfies Record<LocalInputLoss["reason"], LostInput["reason"]>;

// The host protocol names no committed edit yet; each is reported as the input it was made with.
const REPORTED_LOCAL_EDIT = {
    label: "labelEdit",
    property: "panelInput",
    move: "gesture",
    resize: "gesture",
    waypoints: "gesture",
} as const satisfies Record<LocalEditKind, LostInput["edit"]>;

function reportedEditOf(loss: LocalInputLoss): LostInput["edit"] {
    return loss.kind === "localEdit" ? REPORTED_LOCAL_EDIT[loss.edit] : loss.kind;
}

/** A name as a report shows it: trimmed; a blank one names nothing. */
export function shownName(value: unknown): string | undefined {
    const text = typeof value === "string" ? value.trim() : "";
    return text === "" ? undefined : text;
}

/** Leaves out what is not known, so the report crosses a JSON channel unchanged. */
function withKnown(report: LostEditReport): LostEditReport {
    return Object.fromEntries(
        Object.entries(report).filter(([, value]) => value !== undefined),
    ) as unknown as LostEditReport;
}

/**
 * The report of input an import dropped. The element is named as the user saw
 * it while they edited, before the import; after it only when it had no name before.
 */
export function lostInputReport(
    loss: LocalInputLoss,
    names: { readonly before?: string; readonly after?: string },
): LostEditReport {
    return withKnown({
        warning: localInputLossWarning(loss),
        edit: reportedEditOf(loss),
        reason: LOST_INPUT_REASON[loss.reason],
        elementId: loss.elementId,
        elementName: names.before ?? names.after,
        text: "text" in loss ? loss.text : undefined,
    });
}

/** The report of a command the kernel stopped because it threw. */
export function stoppedCommandReport(
    stopped: StoppedCommand,
    element: { readonly elementId?: string; readonly elementName?: string },
): LostEditReport {
    return withKnown({
        warning: stoppedCommandWarning(stopped),
        edit: "command",
        reason: "commandFailed",
        elementId: element.elementId,
        elementName: element.elementName,
    });
}

/** The report of an edit a lock refused: its first one, or a label commit with the text it drops. */
export function refusedEditReport(
    reason: EditingLockReason,
    element: { readonly elementId?: string; readonly elementName?: string },
    typedText?: string,
): LostEditReport {
    return withKnown({
        warning: refusedEditWarning(reason, typedText),
        edit: "refusedEdit",
        reason,
        elementId: element.elementId,
        elementName: element.elementName,
        text: typedText,
    });
}

/** The element a command ran on, by its business object's id: an external label's is its element's. */
export function lostElementOf(
    element: { readonly id: string; readonly businessObject?: unknown } | undefined,
    elementName: string | undefined,
): { readonly elementId?: string; readonly elementName?: string } {
    if (!element) {
        return {};
    }
    const businessObjectId = (element.businessObject as { id?: unknown } | undefined)?.id;
    return {
        elementId: typeof businessObjectId === "string" ? businessObjectId : element.id,
        ...(elementName === undefined ? {} : { elementName }),
    };
}

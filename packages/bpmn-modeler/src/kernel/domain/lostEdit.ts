import { type LocalInputLoss, localInputLossWarning } from "./localInputLoss";
import { type StoppedCommand, stoppedCommandWarning } from "./stoppedCommand";

/** Why an edit of the user's was lost: an outside change replaced it, the re-import failed, or it threw. */
export type LostEditReason = "outsideChange" | "importFailed" | "commandFailed";

/** An edit of the user's that never reached the diagram, or was stopped while it ran. */
export interface LostEditReport {
    /** The line `onWarning` gets for the same loss. */
    readonly warning: string;
    readonly edit: LocalInputLoss["kind"] | "command";
    readonly reason: LostEditReason;
    readonly elementId?: string;
    readonly elementName?: string;
    /** What the user typed, where the edit was text. */
    readonly text?: string;
}

const LOST_INPUT_REASON = {
    imported: "outsideChange",
    gone: "outsideChange",
    changed: "outsideChange",
    unknownDrag: "outsideChange",
    failed: "importFailed",
} as const satisfies Record<LocalInputLoss["reason"], LostEditReason>;

function shownText(value: unknown): string | undefined {
    const text = typeof value === "string" ? value.trim() : "";
    return text === "" ? undefined : text;
}

/** The label an element shows: its name, or a text annotation's text. */
export function shownElementName(businessObject: unknown): string | undefined {
    if (typeof businessObject !== "object" || businessObject === null) {
        return undefined;
    }
    const { name, text } = businessObject as { name?: unknown; text?: unknown };
    return shownText(name) ?? shownText(text);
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
        edit: loss.kind,
        reason: LOST_INPUT_REASON[loss.reason],
        elementId: loss.elementId,
        elementName: names.before ?? names.after,
        text: loss.kind === "gesture" ? undefined : loss.text,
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

/** The element a command ran on, by its business object's id: an external label's is its element's. */
export function lostElementOf(
    element: { readonly id: string; readonly businessObject?: unknown } | undefined,
): { readonly elementId?: string; readonly elementName?: string } {
    if (!element) {
        return {};
    }
    const businessObjectId = (element.businessObject as { id?: unknown } | undefined)?.id;
    const elementName = shownElementName(element.businessObject);
    return {
        elementId: typeof businessObjectId === "string" ? businessObjectId : element.id,
        ...(elementName === undefined ? {} : { elementName }),
    };
}
